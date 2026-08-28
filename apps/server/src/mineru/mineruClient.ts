import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import unzipper from 'unzipper';
import {
  MineruContentListSchema,
  MineruMiddleJsonSchema,
  MineruTaskStatusSchema,
  type MineruImage,
  type MineruParseResult,
} from './mineruTypes.js';

export interface MineruClientOptions {
  apiBaseUrl?: string;
  apiKey?: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

/** MinerU 公网 Open Platform API，不依赖任何本地 MinerU 配置。 */
export const PUBLIC_MINERU_API_BASE = 'https://mineru.net/api/v4';

interface BatchCreateResponse {
  batchId: string;
  fileUrl: string;
}

export class MineruClient {
  private readonly options: MineruClientOptions;

  constructor(options: MineruClientOptions = {}) {
    this.options = {
      apiBaseUrl: options.apiBaseUrl ?? PUBLIC_MINERU_API_BASE,
      apiKey: options.apiKey ?? process.env.MINERU_API_TOKEN ?? process.env.MINERU_API_KEY,
      pollIntervalMs: options.pollIntervalMs ?? 2000,
      timeoutMs: options.timeoutMs ?? 300_000,
    };
  }

  /**
   * MinerU v4 本地文件解析流程：
   *   1. POST /file-urls/batch 获取 batch_id 和预签名上传地址
   *   2. PUT 文件原始字节到预签名地址（不带 Content-Type）
   *   3. GET /extract-results/batch/:batchId 轮询
   *   4. 下载 full_zip_url 并解压出 full.md / content_list / images
   */
  async parse(pdfPath: string): Promise<MineruParseResult> {
    const batch = await this.createBatch(pdfPath);
    const resultRecord = await this.waitForBatch(batch.batchId);
    return this.fetchBatchResult(resultRecord);
  }

  private async createBatch(pdfPath: string): Promise<BatchCreateResponse> {
    const fileName = path.basename(pdfPath);
    const response = await this.fetchWithTimeout(`${this.options.apiBaseUrl}/file-urls/batch`, {
      method: 'POST',
      headers: {
        ...this.authHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        files: [{ name: fileName, is_ocr: false }],
        model_version: 'vlm',
        language: 'ch',
        enable_table: true,
        enable_formula: true,
      }),
    });
    if (!response.ok) {
      throw new Error(`MinerU create batch failed: HTTP ${response.status} ${await response.text()}`);
    }
    const json = await response.json() as { code?: number; msg?: string; data?: { batch_id?: string; file_urls?: string[] } };
    if (json.code !== 0 || !json.data?.batch_id || !json.data.file_urls?.[0]) {
      throw new Error(`MinerU create batch failed: ${JSON.stringify(json)}`);
    }

    const fileData = await fs.readFile(pdfPath);
    await this.putPresignedUrl(json.data.file_urls[0], fileData);
    return { batchId: json.data.batch_id, fileUrl: json.data.file_urls[0] };
  }

  /** PUT 预签名 URL：不能带 Content-Type，否则 OSS 签名校验失败。 */
  private async putPresignedUrl(url: string, data: Buffer): Promise<void> {
    const parsed = new URL(url);
    await new Promise<void>((resolve, reject) => {
      const req = https.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: `${parsed.pathname}${parsed.search}`,
          method: 'PUT',
          headers: { 'Content-Length': data.length },
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            res.resume();
            resolve();
          } else {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => reject(new Error(`MinerU file upload failed: HTTP ${res.statusCode} ${Buffer.concat(chunks).toString('utf8').slice(0, 300)}`)));
          }
        },
      );
      req.on('error', reject);
      req.end(data);
    });
  }

  private async waitForBatch(batchId: string): Promise<Record<string, unknown>> {
    const poll = this.options.pollIntervalMs ?? 2000;
    const deadline = Date.now() + (this.options.timeoutMs ?? 300_000);
    while (Date.now() < deadline) {
      const response = await this.fetchWithTimeout(
        `${this.options.apiBaseUrl}/extract-results/batch/${batchId}`,
        { headers: this.authHeaders() },
      );
      if (!response.ok) throw new Error(`MinerU batch poll failed: HTTP ${response.status}`);
      const json = await response.json() as { code?: number; msg?: string; data?: { extract_result?: Array<Record<string, unknown>> } };
      if (json.code !== 0) throw new Error(`MinerU batch poll failed: ${JSON.stringify(json)}`);
      const record = json.data?.extract_result?.[0];
      if (!record) {
        await new Promise((resolve) => setTimeout(resolve, poll));
        continue;
      }
      const state = String(record.state ?? '');
      if (state === 'done') return record;
      if (state === 'failed') {
        throw new Error(`MinerU batch ${batchId} failed: ${record.err_msg ?? JSON.stringify(record)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, poll));
    }
    throw new Error(`MinerU batch ${batchId} timed out`);
  }

  private async fetchBatchResult(record: Record<string, unknown>): Promise<MineruParseResult> {
    const zipUrl = typeof record.full_zip_url === 'string' ? record.full_zip_url : null;
    if (!zipUrl) throw new Error(`MinerU result has no full_zip_url: ${JSON.stringify(record)}`);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mineru-result-'));
    const zipPath = path.join(tmpDir, 'result.zip');
    await this.downloadZip(zipUrl, zipPath);

    const dir = await unzipper.Open.file(zipPath);
    const extracted: Record<string, string> = {};
    const images: MineruImage[] = [];
    for (const file of dir.files) {
      if (file.type !== 'File') continue;
      const relative = file.path;
      const dest = path.join(tmpDir, relative);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const buffer = await file.buffer();
      await fs.writeFile(dest, buffer);
      extracted[relative] = dest;
      if (relative.includes('/images/') || relative.startsWith('images/')) {
        images.push({ name: path.basename(relative), localPath: dest });
      }
    }

    const documentMd =
      readExtracted(extracted, (p) => p.endsWith('/full.md') || p === 'full.md') ?? '';
    const contentList = MineruContentListSchema.parse(
      JSON.parse(readExtracted(extracted, (p) => p.endsWith('_content_list.json')) ?? '[]'),
    );
    const layoutRaw = readExtracted(extracted, (p) => p.endsWith('layout.json') || p.endsWith('middle.json'));
    const middleJson = layoutRaw ? MineruMiddleJsonSchema.parse(JSON.parse(layoutRaw)) : {};

    if (!documentMd && contentList.length === 0) {
      throw new Error('MinerU result zip contained no markdown or content list');
    }

    return {
      taskId: String(record.batch_id ?? 'batch'),
      documentMd,
      contentList,
      middleJson,
      images,
    };
  }

  private async downloadZip(url: string, dest: string): Promise<void> {
    let response = await this.fetchWithTimeout(url, { headers: this.authHeaders() });
    if (!response.ok) {
      // OSS 预签名下载地址允许不带鉴权头
      response = await this.fetchWithTimeout(url, {});
    }
    if (!response.ok) throw new Error(`MinerU zip download failed: HTTP ${response.status}`);
    await fs.writeFile(dest, Buffer.from(await response.arrayBuffer()));
  }

  private authHeaders(): Record<string, string> {
    if (!this.options.apiKey) return {};
    return { Authorization: `Bearer ${this.options.apiKey}` };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  }
}

function readExtracted(extracted: Record<string, string>, predicate: (p: string) => boolean): string | null {
  const key = Object.keys(extracted).find(predicate);
  return key ? fsSync.readFileSync(extracted[key]!, 'utf8') : null;
}

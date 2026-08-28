import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { parsePaperDocument } from '@paper-court/paper-schema';
import { createMockMineruResult } from '../mineru/mockMineru.js';
import { MineruClient } from '../mineru/mineruClient.js';
import { normalizeMineruResult, paperDocumentToJson } from '../mineru/paperNormalizer.js';
import type { MineruParseResult } from '../mineru/mineruTypes.js';
import { ensurePaperDirs, paperMineruDir, paperNormalizedFile, paperAssetsDir } from '../storage/paths.js';
import type { JobStore } from '../storage/jobStore.js';

export function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fsSync.readFileSync(filePath)).digest('hex');
}

function createMineruClient(): MineruClient {
  // Phase 3：默认使用 MinerU 公网 Open Platform API。
  // 不再读取本地 MINERU_BASE_URL；可选 API Token 通过环境变量提供。
  return new MineruClient({
    apiKey: process.env.MINERU_API_TOKEN ?? process.env.MINERU_API_KEY,
    pollIntervalMs: Number(process.env.MINERU_POLL_INTERVAL_MS ?? 2000),
    timeoutMs: Number(process.env.MINERU_TIMEOUT_MS ?? 300_000),
  });
}

async function saveMineruOutputs(paperId: string, result: MineruParseResult): Promise<void> {
  const mineruDir = paperMineruDir(paperId);
  await fs.mkdir(mineruDir, { recursive: true });
  await fs.writeFile(path.join(mineruDir, 'document.md'), result.documentMd, 'utf8');
  await fs.writeFile(path.join(mineruDir, 'content_list.json'), JSON.stringify(result.contentList, null, 2), 'utf8');
  await fs.writeFile(path.join(mineruDir, 'middle.json'), JSON.stringify(result.middleJson, null, 2), 'utf8');

  const assetsDir = paperAssetsDir(paperId);
  await fs.mkdir(path.join(assetsDir, 'images'), { recursive: true });

  for (const image of result.images) {
    const dest = path.join(assetsDir, 'images', path.basename(image.name));
    if (image.localPath) {
      await fs.copyFile(image.localPath, dest);
    } else if (image.url) {
      const response = await fetch(image.url);
      if (response.ok) {
        await fs.writeFile(dest, Buffer.from(await response.arrayBuffer()));
      }
    }
  }
}

export async function runParsePipeline(paperId: string, pdfPath: string, store: JobStore, jobId: string): Promise<void> {
  const startedAt = new Date().toISOString();
  store.updateJob(jobId, { status: 'RUNNING', step: 'PARSING', startedAt, inputHash: sha256File(pdfPath) });
  store.updatePaperStatus(paperId, 'PARSING');

  try {
    ensurePaperDirs(paperId);

    const client = createMineruClient();
    // 仅在显式要求 mock 时（如无网络测试）才使用本地 mock；默认始终请求公网 MinerU。
    const result = process.env.MINERU_MOCK === '1' ? createMockMineruResult(pdfPath) : await client.parse(pdfPath);

    await saveMineruOutputs(paperId, result);

    store.updateJob(jobId, { step: 'NORMALIZING' });
    store.updatePaperStatus(paperId, 'NORMALIZING');

    const paper = normalizeMineruResult(paperId, result);
    await fs.mkdir(path.dirname(paperNormalizedFile(paperId)), { recursive: true });
    await fs.writeFile(paperNormalizedFile(paperId), paperDocumentToJson(paper), 'utf8');

    // Phase 3 mock assets：确保 content_list 中引用的图片存在。
    for (const block of paper.blocks) {
      if (block.assetPath) {
        const dest = path.join(paperAssetsDir(paperId), block.assetPath);
        try {
          await fs.access(dest);
        } catch {
          await fs.mkdir(path.dirname(dest), { recursive: true });
          const label = block.type === 'table' ? 'Table placeholder' : block.type === 'chart' ? 'Chart placeholder' : 'Figure placeholder';
          await fs.writeFile(
            dest,
            `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360"><rect width="600" height="360" fill="#fffdf5"/><text x="300" y="180" text-anchor="middle" fill="#4a3d66" font-size="24">${label}</text></svg>`,
            'utf8',
          );
        }
      }
    }

    store.updateJob(jobId, {
      status: 'SUCCESS',
      step: 'NORMALIZING',
      finishedAt: new Date().toISOString(),
      outputPath: paperNormalizedFile(paperId),
    });
    store.updatePaperStatus(paperId, 'PARSED');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    store.updateJob(jobId, { status: 'FAILED', step: 'PARSING', finishedAt: new Date().toISOString(), error: message });
    store.updatePaperStatus(paperId, 'FAILED', message);
  }
}

export function loadNormalizedPaper(paperId: string) {
  return fs.readFile(paperNormalizedFile(paperId), 'utf8').then((raw) => parsePaperDocument(JSON.parse(raw)));
}

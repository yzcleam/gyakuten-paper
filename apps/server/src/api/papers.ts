import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import type { JobRecord, JobStore } from '../storage/jobStore.js';
import {
  ensurePaperDirs,
  paperAssetFile,
  paperGenerationFile,
  paperNormalizedFile,
  paperUploadFile,
  safeCaseId,
} from '../storage/paths.js';
import { runParsePipeline, loadNormalizedPaper } from '../services/paperService.js';
import { runAutoPipeline } from '../services/pipelineService.js';
import { runCaseRepair, runPhase4Foundation, runScenesRegeneration } from '../services/compilerService.js';
import { applyLlmSettings, getEffectiveLlmSettings, saveLlmSettings, type LlmSettings } from '../storage/llmSettings.js';

const TOOL_CHAIN_MESSAGE = /^(Agent 调用工具|工具返回|Agent 输出|Agent 回合结束|DeepSeek Harness Agent 开始)/;

function isToolChainMessage(message: string): boolean {
  return TOOL_CHAIN_MESSAGE.test(message);
}

function isDebugRequest(query: { debug?: string }): boolean {
  return query.debug === '1'
    || process.env.DSH_DEBUG === '1'
    || process.env.LLM_DEBUG === '1';
}

/** 普通流式页面不返回具体工具调用链；调试模式（?debug=1 或 DSH_DEBUG/LLM_DEBUG=1）才返回。 */
function sanitizeJobForStream(job: JobRecord, debug: boolean): JobRecord {
  if (debug) return job;
  return {
    ...job,
    message: job.message && !isToolChainMessage(job.message) ? job.message : null,
    log: (job.log ?? []).filter((line) => !isToolChainMessage(line)),
  };
}

export async function registerPaperRoutes(app: FastifyInstance, opts: { jobStore: JobStore }): Promise<void> {
  const store = opts.jobStore;

  app.post('/api/papers', async (request, reply) => {
    const data = await request.file();
    if (!data) return reply.code(400).send({ error: 'missing file field: file' });

    const originalName = data.filename || 'paper.pdf';
    const lower = originalName.toLowerCase();
    const mime = data.mimetype.toLowerCase();
    if (!lower.endsWith('.pdf') && mime !== 'application/pdf') {
      return reply.code(400).send({ error: 'only PDF uploads are supported' });
    }

    const paperId = crypto.randomUUID();
    ensurePaperDirs(paperId);
    await pipeline(data.file, createWriteStream(paperUploadFile(paperId)));
    const paper = store.createPaper(paperId, originalName);
    return reply.code(201).send(paper);
  });

  app.get('/api/papers/:paperId', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paper = store.getPaper(paperId);
    if (!paper) return reply.code(404).send({ error: 'paper not found' });
    return {
      ...paper,
      hasNormalized: fs.existsSync(paperNormalizedFile(paperId)),
      hasPdf: fs.existsSync(paperUploadFile(paperId)),
    };
  });

  app.post('/api/papers/:paperId/build', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paper = store.getPaper(paperId);
    if (!paper) return reply.code(404).send({ error: 'paper not found' });
    const pdfPath = paperUploadFile(paperId);
    if (!fs.existsSync(pdfPath)) return reply.code(409).send({ error: 'original PDF is missing' });

    const jobId = crypto.randomUUID();
    store.createJob({
      id: jobId,
      paperId,
      step: 'PARSING',
      status: 'PENDING',
      inputHash: null,
      outputPath: null,
      startedAt: null,
      finishedAt: null,
    });

    // 异步执行 Phase 3：MinerU 解析 + Normalize。不等待，前端轮询 build status。
    void runParsePipeline(paperId, pdfPath, store, jobId);

    return reply.code(202).send(store.getJob(jobId));
  });

  app.post('/api/papers/:paperId/pipeline', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paper = store.getPaper(paperId);
    if (!paper) return reply.code(404).send({ error: 'paper not found' });
    const pdfPath = paperUploadFile(paperId);
    if (!fs.existsSync(pdfPath)) return reply.code(409).send({ error: 'original PDF is missing' });

    const jobId = crypto.randomUUID();
    store.createJob({
      id: jobId,
      paperId,
      step: 'PARSING',
      status: 'PENDING',
      inputHash: null,
      outputPath: null,
      startedAt: null,
      finishedAt: null,
    });
    void runAutoPipeline(paperId, pdfPath, store, jobId);
    return reply.code(202).send(store.getJob(jobId));
  });

  app.post('/api/papers/:paperId/compile', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paperRecord = store.getPaper(paperId);
    if (!paperRecord) return reply.code(404).send({ error: 'paper not found' });
    try {
      const paper = await loadNormalizedPaper(paperId);
      const jobId = crypto.randomUUID();
      store.createJob({
        id: jobId,
        paperId,
        step: 'EXTRACTING_FACTS',
        status: 'PENDING',
        inputHash: null,
        outputPath: null,
        startedAt: null,
        finishedAt: null,
      });
      void runPhase4Foundation(paperId, paper, store, jobId);
      return reply.code(202).send(store.getJob(jobId));
    } catch {
      return reply.code(409).send({ error: 'normalized paper not ready' });
    }
  });

  app.post('/api/papers/:paperId/repair', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paperRecord = store.getPaper(paperId);
    if (!paperRecord) return reply.code(404).send({ error: 'paper not found' });
    const existing = store.listJobs(paperId).filter((job) => job.status === 'RUNNING' || job.status === 'PENDING');
    if (existing.length > 0) {
      return reply.code(409).send({ error: 'paper already has an active job' });
    }
    try {
      await loadNormalizedPaper(paperId);
      const jobId = crypto.randomUUID();
      store.createJob({
        id: jobId,
        paperId,
        step: 'SCENES_REPAIR',
        status: 'PENDING',
        inputHash: null,
        outputPath: null,
        startedAt: null,
        finishedAt: null,
      });
      void runCaseRepair(paperId, store, jobId);
      return reply.code(202).send(store.getJob(jobId));
    } catch {
      return reply.code(409).send({ error: 'generation artifacts are not ready for repair' });
    }
  });

  app.post('/api/papers/:paperId/regenerate-scenes', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const paperRecord = store.getPaper(paperId);
    if (!paperRecord) return reply.code(404).send({ error: 'paper not found' });
    const existing = store.listJobs(paperId).filter((job) => job.status === 'RUNNING' || job.status === 'PENDING');
    if (existing.length > 0) {
      return reply.code(409).send({ error: 'paper already has an active job' });
    }
    try {
      await loadNormalizedPaper(paperId);
      const jobId = crypto.randomUUID();
      store.createJob({
        id: jobId,
        paperId,
        step: 'WRITING_SCENES',
        status: 'PENDING',
        inputHash: null,
        outputPath: null,
        startedAt: null,
        finishedAt: null,
      });
      void runScenesRegeneration(paperId, store, jobId);
      return reply.code(202).send(store.getJob(jobId));
    } catch {
      return reply.code(409).send({ error: 'generation artifacts are not ready for scenes regeneration' });
    }
  });

  app.get('/api/papers/:paperId/generation/:artifact', async (request, reply) => {
    const { paperId, artifact } = request.params as { paperId: string; artifact: string };
    if (!safeCaseId(paperId) || !/^[a-zA-Z0-9_-]+$/.test(artifact)) {
      return reply.code(400).send({ error: 'invalid paper or artifact id' });
    }
    const file = paperGenerationFile(paperId, artifact);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'artifact not found' });
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  });

  app.get('/api/settings/llm', async (_request, reply) => {
    return getEffectiveLlmSettings();
  });

  app.put('/api/settings/llm', async (request, reply) => {
    const body = request.body as Partial<LlmSettings>;
    const settings: LlmSettings = {
      provider: body.provider === 'openai' ? 'openai' : 'dsh',
      apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl.trim() : undefined,
      textModel: typeof body.textModel === 'string' ? body.textModel.trim() : undefined,
      visionModel: typeof body.visionModel === 'string' ? body.visionModel.trim() : undefined,
    };
    const saved = saveLlmSettings(settings);
    applyLlmSettings(saved);
    return saved;
  });

  app.get('/api/jobs/active', async (request, reply) => {
    const job = store.getLatestActiveJob();
    if (!job) return reply.code(404).send({ error: 'no active job' });
    const paper = store.getPaper(job.paperId);
    const debug = isDebugRequest(request.query as { debug?: string });
    return { job: sanitizeJobForStream(job, debug), paper };
  });

  app.get('/api/builds/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const job = store.getJob(jobId);
    if (!job) return reply.code(404).send({ error: 'job not found' });
    const debug = isDebugRequest(request.query as { debug?: string });
    return sanitizeJobForStream(job, debug);
  });

  app.get('/api/papers/:paperId/normalized', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const file = paperNormalizedFile(paperId);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'normalized paper not ready' });
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  });

  app.get('/api/papers/:paperId/source/:blockId', async (request, reply) => {
    const { paperId, blockId } = request.params as { paperId: string; blockId: string };
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const file = paperNormalizedFile(paperId);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'normalized paper not ready' });
    const paper = JSON.parse(fs.readFileSync(file, 'utf8')) as { blocks: Array<Record<string, unknown>> };
    const block = paper.blocks.find((item) => item.id === blockId);
    if (!block) return reply.code(404).send({ error: 'block not found' });
    return block;
  });

  app.get('/api/papers/:paperId/assets/*', async (request, reply) => {
    const { paperId } = request.params as { paperId: string };
    const wildcard = (request.params as Record<string, unknown>)['*'];
    const asset = Array.isArray(wildcard) ? wildcard.join('/') : String(wildcard ?? '');
    if (!safeCaseId(paperId)) return reply.code(400).send({ error: 'invalid paper id' });
    const file = paperAssetFile(paperId, asset);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'paper asset not found' });
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.pdf' ? 'application/pdf' : 'image/svg+xml';
    return reply.type(type).send(fs.createReadStream(file));
  });
}

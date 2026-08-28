import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fastifyMultipart from '@fastify/multipart';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDataDirs, PROJECT_ROOT } from './storage/paths.js';
import { loadLocalEnvFile } from './env.js';
import { initLlmSettings } from './storage/llmSettings.js';
import { JobStore } from './storage/jobStore.js';
import { registerApiRoutes } from './api/routes.js';
import { registerPaperRoutes } from './api/papers.js';
import { killHarnessRuntimesForJob, shutdownHarnessRuntimes } from '@paper-court/paper-compiler';

export interface AppOptions {
  logger?: boolean;
  webDist?: string;
  jobStore?: JobStore;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  loadLocalEnvFile();
  initLlmSettings();
  ensureDataDirs();
  const app = Fastify({ logger: options.logger ?? true });
  const store = options.jobStore ?? new JobStore();
  app.decorate('jobStore', store);

  // 上次进程异常退出时，数据库里可能残留 RUNNING/PENDING 的僵尸任务。
  // 启动时不直接全部杀死，而是只清理“心跳已经明显过期”的任务，
  // 避免 dev server 一重启就把另一个仍在跑的任务误杀。
  const staleJobIds = store.failStaleHeartbeatJobs(
    Number(process.env.JOB_STARTUP_STALE_MS ?? 15_000),
    '服务重启，任务已中断',
  );
  if (staleJobIds.length > 0) {
    app.log.warn({ staleJobCount: staleJobIds.length }, 'startup: marked stale active jobs as failed');
  }

  // 心跳看门狗：运行中的 job 如果长时间没有心跳，自动判失败，并强杀对应 DSH 子进程。
  const heartbeatWatchdog = store.startHeartbeatWatchdog({
    intervalMs: Number(process.env.JOB_WATCHDOG_INTERVAL_MS ?? 30_000),
    staleMs: Number(process.env.JOB_WATCHDOG_STALE_MS ?? 120_000),
    onStale: (jobIds) => {
      for (const jobId of jobIds) killHarnessRuntimesForJob(jobId);
    },
  });

  await app.register(cors, { origin: true });
  await app.register(fastifyMultipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
  await app.register(registerApiRoutes);
  await app.register(registerPaperRoutes, { jobStore: store });

  const webDist = options.webDist ?? path.resolve(PROJECT_ROOT, 'apps/web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
      return reply.type('text/html').send(fs.readFileSync(path.join(webDist, 'index.html'), 'utf8'));
    });
  }

  app.addHook('onClose', async () => {
    heartbeatWatchdog.stop();
    shutdownHarnessRuntimes();
    store.close();
  });
  return app;
}

import type { JobStore } from '../storage/jobStore.js';
import { runParsePipeline, loadNormalizedPaper } from './paperService.js';
import { runPhase4Foundation } from './compilerService.js';

/**
 * 一键流水线：MinerU 解析 → Normalize → Phase 4 编译 → Case Compiler。
 * 复用同一个 jobId，前端只需轮询 GET /api/builds/:jobId。
 */
export async function runAutoPipeline(
  paperId: string,
  pdfPath: string,
  store: JobStore,
  jobId: string,
): Promise<void> {
  await runParsePipeline(paperId, pdfPath, store, jobId);
  const paper = store.getPaper(paperId);
  if (!paper || paper.status !== 'PARSED') return;

  const normalized = await loadNormalizedPaper(paperId);
  await runPhase4Foundation(paperId, normalized, store, jobId);
}

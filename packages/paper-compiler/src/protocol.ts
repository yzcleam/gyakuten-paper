import type { ZodType } from 'zod';
import type { PaperDocument } from '@paper-court/paper-schema';
import type { GenerationProgressEvent } from './progress.js';

export type CompilerStep =
  | 'facts.extract'
  | 'claims.graph.build'
  | 'evidence.build'
  | 'case.plan'
  | 'puzzles.design'
  | 'scenes.write'
  | 'scenes.stage.write'
  | 'scenes.repair';

export interface CompilerRequest<T> {
  step: CompilerStep;
  taskId: string;
  paperId: string;
  inputHash: string;
  promptVersion: string;
  document: PaperDocument;
  context: Record<string, unknown>;
  schema: ZodType<T>;
  /** Agent / Provider 可以主动报告进度、心跳或申请续时。 */
  onProgress?: (event: GenerationProgressEvent) => void;
}

export interface CompilerResponse<T> {
  step: CompilerStep;
  output: T;
  model: string;
  promptVersion: string;
  timestamp: string;
  inputHash: string;
}

export interface CompilerAgent {
  run<T>(request: CompilerRequest<T>): Promise<CompilerResponse<T>>;
}

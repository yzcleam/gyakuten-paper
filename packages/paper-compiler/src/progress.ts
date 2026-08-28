import type { CompilerStep } from './protocol.js';

export interface GenerationProgressEvent {
  step: CompilerStep | string;
  message: string;
  /** 0-100；不传表示只刷新心跳/消息，不改变进度。 */
  progress?: number;
  /** true 表示本次是心跳/续时报告，前端应刷新等待超时。 */
  heartbeat?: boolean;
}

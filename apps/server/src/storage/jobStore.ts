import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

export type PaperStatus =
  | 'UPLOADED'
  | 'PARSING'
  | 'NORMALIZING'
  | 'PARSED'
  | 'EXTRACTING_FACTS'
  | 'CLAIMS_BUILT'
  | 'BUILDING_EVIDENCE'
  | 'PLANNING_CASE'
  | 'DESIGNING_PUZZLES'
  | 'WRITING_SCENES'
  | 'COMPILED'
  | 'BUILD_FAILED'
  | 'READY'
  | 'FAILED';

export type JobStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED';

export interface PaperRecord {
  id: string;
  originalName: string;
  status: PaperStatus;
  createdAt: string;
  updatedAt: string;
  error: string | null;
}

export interface JobRecord {
  id: string;
  paperId: string;
  step: string;
  status: JobStatus;
  inputHash: string | null;
  outputPath: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  retryCount: number;
  error: string | null;
  progress: number;
  message: string | null;
  heartbeatAt: string | null;
  /** 非心跳的进度/工具调用消息日志，按时间顺序保存。 */
  log: string[];
}

export class JobStore {
  private readonly db: DatabaseSync;

  constructor(file = path.join(DATA_DIR, 'paper-court.db')) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS papers (
        id TEXT PRIMARY KEY,
        original_name TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        paper_id TEXT NOT NULL,
        step TEXT NOT NULL,
        status TEXT NOT NULL,
        input_hash TEXT,
        output_path TEXT,
        started_at TEXT,
        finished_at TEXT,
        retry_count INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        message TEXT,
        heartbeat_at TEXT,
        log TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_jobs_paper_id ON jobs(paper_id);
    `);
    this.ensureColumn('jobs', 'progress', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('jobs', 'message', 'TEXT');
    this.ensureColumn('jobs', 'heartbeat_at', 'TEXT');
    this.ensureColumn('jobs', 'log', 'TEXT');
  }

  /** 兼容旧版 SQLite 数据库：缺少新列时自动 ALTER TABLE 补列。 */
  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((col) => col.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  createPaper(id: string, originalName: string): PaperRecord {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO papers(id, original_name, status, created_at, updated_at, error)
      VALUES (?, ?, 'UPLOADED', ?, ?, NULL)
    `).run(id, originalName, now, now);
    return this.getPaper(id)!;
  }

  updatePaperStatus(id: string, status: PaperStatus, error: string | null = null): PaperRecord {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE papers SET status = ?, updated_at = ?, error = ? WHERE id = ?
    `).run(status, now, error, id);
    return this.getPaper(id)!;
  }

  getPaper(id: string): PaperRecord | null {
    const row = this.db.prepare('SELECT * FROM papers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? rowToPaper(row) : null;
  }

  createJob(record: Omit<JobRecord, 'retryCount' | 'error' | 'progress' | 'message' | 'heartbeatAt' | 'log'>): JobRecord {
    this.db.prepare(`
      INSERT INTO jobs(id, paper_id, step, status, input_hash, output_path, started_at, finished_at, retry_count, error, progress, message, heartbeat_at, log)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, NULL, NULL)
    `).run(record.id, record.paperId, record.step, record.status, record.inputHash, record.outputPath, record.startedAt, record.finishedAt);
    return this.getJob(record.id)!;
  }

  updateJob(
    id: string,
    patch: Partial<Pick<JobRecord, 'status' | 'step' | 'outputPath' | 'inputHash' | 'startedAt' | 'finishedAt' | 'error' | 'progress' | 'message' | 'heartbeatAt' | 'log'>> & { retryCount?: number },
  ): JobRecord {
    const current = this.getJob(id);
    if (!current) throw new Error(`Job ${id} not found`);
    const next = { ...current, ...patch };
    this.db.prepare(`
      UPDATE jobs SET step=?, status=?, input_hash=?, output_path=?, started_at=?, finished_at=?, retry_count=?, error=?, progress=?, message=?, heartbeat_at=?, log=?
      WHERE id=?
    `).run(next.step, next.status, next.inputHash, next.outputPath, next.startedAt, next.finishedAt, next.retryCount, next.error, next.progress, next.message, next.heartbeatAt, JSON.stringify(next.log), id);
    return this.getJob(id)!;
  }

  getJob(id: string): JobRecord | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? rowToJob(row) : null;
  }

  listJobs(paperId: string): JobRecord[] {
    const rows = this.db.prepare('SELECT * FROM jobs WHERE paper_id = ? ORDER BY started_at DESC').all(paperId) as unknown as Record<string, unknown>[];
    return rows.map(rowToJob);
  }

  getLatestActiveJob(): JobRecord | null {
    const row = this.db.prepare(`
      SELECT * FROM jobs
      WHERE status IN ('RUNNING', 'PENDING')
      ORDER BY started_at DESC
      LIMIT 1
    `).get() as Record<string, unknown> | undefined;
    return row ? rowToJob(row) : null;
  }

  /** 服务启动时清理上次异常退出遗留的 RUNNING/PENDING 任务，避免前端恢复僵尸 job。 */
  failStaleActiveJobs(reason = '服务重启，任务已中断'): number {
    const now = new Date().toISOString();
    const active = this.db.prepare(`SELECT id, paper_id FROM jobs WHERE status IN ('RUNNING','PENDING')`).all() as Array<{ id: string; paper_id: string }>;
    const updateJob = this.db.prepare(`
      UPDATE jobs SET status='FAILED', error=?, finished_at=?, heartbeat_at=? WHERE id=?
    `);
    const updatePaper = this.db.prepare(`
      UPDATE papers SET status='FAILED', updated_at=?, error=? WHERE id=?
    `);
    for (const job of active) {
      updateJob.run(reason, now, now, job.id);
      updatePaper.run(reason, now, job.paper_id);
    }
    return active.length;
  }

  /** 看门狗：只清理心跳/启动时间超过阈值的 RUNNING/PENDING 任务，返回被清理的 job id。 */
  failStaleHeartbeatJobs(staleMs: number, reason = '心跳超时，任务已中断'): string[] {
    const now = Date.now();
    const active = this.db.prepare(`SELECT id, paper_id, heartbeat_at, started_at FROM jobs WHERE status IN ('RUNNING','PENDING')`).all() as Array<{
      id: string;
      paper_id: string;
      heartbeat_at: string | null;
      started_at: string | null;
    }>;
    const staleIds: string[] = [];
    const failedAt = new Date().toISOString();
    const updateJob = this.db.prepare(`
      UPDATE jobs SET status='FAILED', error=?, finished_at=?, heartbeat_at=? WHERE id=?
    `);
    const updatePaper = this.db.prepare(`
      UPDATE papers SET status='FAILED', updated_at=?, error=? WHERE id=?
    `);
    for (const job of active) {
      const timestamp = job.heartbeat_at ?? job.started_at;
      if (!timestamp) continue;
      const time = Date.parse(timestamp);
      if (Number.isNaN(time) || now - time < staleMs) continue;
      staleIds.push(job.id);
      updateJob.run(reason, failedAt, failedAt, job.id);
      updatePaper.run(reason, failedAt, job.paper_id);
    }
    return staleIds;
  }

  /** 启动心跳看门狗，周期性清理失活 job；返回停止函数。 */
  startHeartbeatWatchdog(options: {
    intervalMs?: number;
    staleMs?: number;
    onStale?: (jobIds: string[]) => void;
  } = {}): { stop: () => void } {
    const intervalMs = options.intervalMs ?? 30_000;
    const staleMs = options.staleMs ?? 120_000;
    const timer = setInterval(() => {
      try {
        const staleIds = this.failStaleHeartbeatJobs(staleMs);
        if (staleIds.length > 0) options.onStale?.(staleIds);
      } catch (error) {
        console.error('[job-watchdog] failed to mark stale jobs:', error);
      }
    }, intervalMs);
    timer.unref?.();
    return { stop: () => clearInterval(timer) };
  }

  close(): void {
    this.db.close();
  }
}

function rowToPaper(row: Record<string, unknown>): PaperRecord {
  return {
    id: String(row.id),
    originalName: String(row.original_name),
    status: String(row.status) as PaperStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    error: row.error == null ? null : String(row.error),
  };
}

function rowToJob(row: Record<string, unknown>): JobRecord {
  let log: string[] = [];
  if (typeof row.log === 'string' && row.log.length > 0) {
    try {
      const parsed = JSON.parse(row.log);
      if (Array.isArray(parsed)) log = parsed.map((item) => String(item));
    } catch {
      log = [];
    }
  }
  return {
    id: String(row.id),
    paperId: String(row.paper_id),
    step: String(row.step),
    status: String(row.status) as JobStatus,
    inputHash: row.input_hash == null ? null : String(row.input_hash),
    outputPath: row.output_path == null ? null : String(row.output_path),
    startedAt: row.started_at == null ? null : String(row.started_at),
    finishedAt: row.finished_at == null ? null : String(row.finished_at),
    retryCount: Number(row.retry_count),
    error: row.error == null ? null : String(row.error),
    progress: Number(row.progress ?? 0),
    message: row.message == null ? null : String(row.message),
    heartbeatAt: row.heartbeat_at == null ? null : String(row.heartbeat_at),
    log,
  };
}

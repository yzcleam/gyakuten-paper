import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ZodType } from 'zod';
import type { GenerationProgressEvent } from './progress.js';

export type ProviderStep = 'facts.extract' | 'claims.graph.build' | 'evidence.build' | 'case.plan' | 'puzzles.design' | 'scenes.write' | 'scenes.stage.write' | 'scenes.repair';

export interface VisionImageInput {
  /** 图片 URL */
  url?: string;
  /** 图片 base64 内容，不含 data:...;base64, 前缀 */
  data?: string;
  /** MIME 类型，base64 模式下默认 image/png */
  mimeType?: string;
}

export interface StructuredGenerationRequest<T> {
  schema: ZodType<T>;
  step?: ProviderStep;
  /** 任务/job ID，用于看门狗和 DSH 子进程托管时定位到具体执行流。 */
  taskId?: string;
  systemPrompt: string;
  userPrompt: string;
  /** 可选：vision 模型图片输入，兼容 OpenAI image_url 消息格式 */
  images?: VisionImageInput[];
  model?: string;
  temperature?: number;
  responseFormat?: 'json_object';
  maxRetries?: number;
  /** 单次请求超时，默认使用 Provider 全局 timeoutMs。 */
  timeoutMs?: number;
  /** 最大总等待时间，心跳刷新也不能超过该上限，默认 timeoutMs * 4。 */
  maxTotalTimeoutMs?: number;
  /** 进度/心跳回调；Agent 和前端可通过它刷新等待超时。 */
  onProgress?: (event: GenerationProgressEvent) => void;
  /** 心跳间隔，默认 3000ms。 */
  heartbeatIntervalMs?: number;
  /** 是否在心跳时模拟阶段内进度增长，默认 true。 */
  simulateProgress?: boolean;
}

export type ChatUserMessage = string | Array<Record<string, unknown>>;

/** 将文本与可选图片组合成 OpenAI-compatible user message content。 */
export function buildUserMessage(userPrompt: string, images: VisionImageInput[] = []): ChatUserMessage {
  if (images.length === 0) return userPrompt;
  return [
    { type: 'text', text: userPrompt },
    ...images.map((image) => {
      const url = image.url ?? `data:${image.mimeType ?? 'image/png'};base64,${image.data ?? ''}`;
      return { type: 'image_url', image_url: { url } };
    }),
  ];
}

export interface LLMProvider {
  generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T>;
}

export interface OpenAICompatibleProviderOptions {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  /** 心跳/进度上报间隔，默认读取 LLM_HEARTBEAT_MS 或 3000ms。 */
  progressIntervalMs?: number;
}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
}

function extractJsonObject(text: string): unknown {
  const cleaned = stripCodeFence(text);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error(`LLM output is not valid JSON: ${cleaned.slice(0, 300)}`);
  }
}

export class OpenAICompatibleProvider implements LLMProvider {
  protected readonly options: Required<Omit<OpenAICompatibleProviderOptions, 'apiKey'>> & Pick<OpenAICompatibleProviderOptions, 'apiKey'>;

  constructor(options: OpenAICompatibleProviderOptions = {}) {
    this.options = {
      baseUrl: options.baseUrl ?? process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
      model: options.model ?? process.env.LLM_MODEL ?? 'gpt-4o-mini',
      timeoutMs: options.timeoutMs ?? Number(process.env.LLM_TIMEOUT_MS ?? 300_000),
      progressIntervalMs: options.progressIntervalMs ?? Number(process.env.LLM_HEARTBEAT_MS ?? 3000),
      apiKey: options.apiKey ?? process.env.LLM_API_KEY,
    };
  }

  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    if (!this.options.apiKey) {
      throw new Error('LLM_API_KEY is not configured');
    }

    const maxRetries = request.maxRetries ?? 3;
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const payload = await this.call(request);
        const parsed = request.schema.parse(payload);
        return parsed;
      } catch (error) {
        lastError = error;
        if (attempt === maxRetries) break;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async call<T>(request: StructuredGenerationRequest<T>): Promise<unknown> {
    const timeoutMs = request.timeoutMs ?? this.options.timeoutMs;
    const maxTotalTimeoutMs = request.maxTotalTimeoutMs ?? timeoutMs * 4;
    const controller = new AbortController();
    const startedAt = Date.now();
    let deadline = startedAt + timeoutMs;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const armTimeout = () => {
      if (timeout) clearTimeout(timeout);
      const remaining = Math.max(0, deadline - Date.now());
      timeout = setTimeout(() => controller.abort(), remaining);
    };

    armTimeout();
    const heartbeatIntervalMs = request.heartbeatIntervalMs ?? this.options.progressIntervalMs ?? 3000;
    let simulatedStageProgress = 0;
    const heartbeat = setInterval(() => {
      const now = Date.now();
      simulatedStageProgress = Math.min(90, simulatedStageProgress + 2);
      request.onProgress?.({
        step: request.step ?? 'unknown',
        message: '模型响应中，心跳正常，Agent 已续时',
        heartbeat: true,
        ...(request.simulateProgress !== false ? { progress: simulatedStageProgress } : {}),
      });
      const maxRemaining = startedAt + maxTotalTimeoutMs - now;
      if (maxRemaining <= 0) {
        controller.abort();
        return;
      }
      deadline = now + Math.min(timeoutMs, maxRemaining);
      armTimeout();
    }, heartbeatIntervalMs);

    try {
      const response = await fetch(`${this.options.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: request.model ?? this.options.model,
          temperature: request.temperature ?? 0.2,
          response_format: request.responseFormat ? { type: request.responseFormat } : undefined,
          messages: [
            { role: 'system', content: request.systemPrompt },
            { role: 'user', content: buildUserMessage(request.userPrompt, request.images) },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`LLM provider HTTP ${response.status}: ${await response.text().then((t) => t.slice(0, 300))}`);
      }
      const json = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error('LLM provider returned no message content');
      return extractJsonObject(content);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`LLM request timed out after ${timeoutMs}ms (heartbeat continued up to ${maxTotalTimeoutMs}ms)`);
      }
      throw error;
    } finally {
      clearInterval(heartbeat);
      if (timeout) clearTimeout(timeout);
    }
  }
}

export interface DeepSeekHarnessProviderOptions extends OpenAICompatibleProviderOptions {
  /** DeepSeek Harness JSON-RPC 运行时的可执行命令；默认 `dsh-jsonrpc-agent`。 */
  command?: string;
  /** 传给运行时的参数；默认只传 `config`。 */
  args?: string[];
  /** 运行子进程的工作目录；默认当前目录。 */
  runtimeCwd?: string;
  /** Agent 会话的工作目录；默认系统临时目录下的 paper-court-dsh-workspace。 */
  cwd?: string;
  /** `dsh-jsonrpc-agent` 所需的 cordis.yml 配置路径。 */
  config?: string;
  /** JSONL 会话日志根目录；默认系统临时目录下的 paper-court-dsh-sessions。 */
  sessionRoot?: string;
  /** 每次模型请求的输出 token 上限；默认 49152。 */
  maxTokens?: number;
}

interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: string | number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface HarnessNotification {
  method: string;
  params: Record<string, any>;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function compactEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function truncate(value: string, max = 160): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null;
}

function formatSchemaIssues(error: unknown): string {
  if (isRecord(error) && Array.isArray(error.issues)) {
    const issues = error.issues as Array<Record<string, any>>;
    return issues.map((issue) => {
      const issuePath = Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path ?? '');
      return `- ${issuePath || '(root)'}: ${issue.message ?? 'invalid'}`;
    }).join('\n');
  }
  return error instanceof Error ? error.message : String(error);
}

function buildRepairPrompt(previousOutput: string, error: unknown, jsonParseError: boolean): string {
  const issueText = jsonParseError
    ? `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`
    : `结构校验失败：\n${formatSchemaIssues(error)}`;
  return `上一轮生成的 JSON 没有通过结构校验。请基于上一轮输出继续修改，不要重新开始，不要改变已经正确的部分，只修正下面列出的问题，然后输出修正后的完整 JSON。\n\n${issueText}\n\n上一轮输出：\n${previousOutput}\n\n请直接输出修正后的完整 JSON，不要额外解释。`;
}

function extractAssistantText(events: unknown[]): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!isRecord(event) || event.type !== 'assistant/message' || !isRecord(event.data)) continue;
    const content = event.data.message?.content;
    if (!Array.isArray(content)) continue;
    const parts: string[] = [];
    for (const block of content) {
      if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    }
    if (parts.length > 0) return parts.join('');
  }
  return '';
}

/**
 * 直接与 DeepSeek Harness 的 `dsh-jsonrpc-agent` 进程通信的极简 JSON-RPC 客户端。
 * 这是 DeepSeek Harness Python SDK / TypeScript SDK 同款外部调用协议：
 * 通过 stdio 上的换行分隔 JSON-RPC 2.0 驱动完整 Agent Loop。
 */
class HarnessRuntime {
  private child: ChildProcess | null = null;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly notificationListeners = new Set<(notification: HarnessNotification) => void>();
  private abortCurrentTurn: ((error: Error) => void) | null = null;
  private stderrTail = '';
  private closed = false;

  constructor(private readonly options: {
    command: string;
    args: string[];
    cwd?: string;
    env: NodeJS.ProcessEnv;
    requestTimeoutMs?: number;
  }) {}

  start(): void {
    if (this.child) return;
    this.closed = false;
    this.stderrTail = '';
    const child = spawn(this.options.command, this.options.args, {
      cwd: this.options.cwd,
      env: compactEnv(this.options.env),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;

    child.stdout.setEncoding('utf8');
    let buffer = '';
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let newlineIndex: number;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line) this.handleLine(line);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4000);
    });

    const failWaiters = (error: Error) => {
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      this.abortCurrentTurn?.(error);
      this.abortCurrentTurn = null;
      for (const listener of this.notificationListeners) {
        try { listener({ method: 'transport.closed', params: { error: error.message } }); } catch { /* ignore */ }
      }
      this.notificationListeners.clear();
    };

    child.on('error', (error) => {
      this.closed = true;
      failWaiters(new Error(`DeepSeek Harness 运行时启动失败：${error.message}`));
    });

    child.on('exit', (code, signal) => {
      this.closed = true;
      const detail = [`exit code: ${code ?? 'null'}`, signal ? `signal: ${signal}` : ''].filter(Boolean).join(', ');
      const tail = this.stderrTail ? `\nstderr tail:\n${this.stderrTail.slice(-1000)}` : '';
      failWaiters(new Error(`DeepSeek Harness 运行时已退出（${detail}）${tail}`));
    });
  }

  async request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown> {
    this.start();
    if (!this.child?.stdin || !this.child.stdin.writable) {
      throw new Error('DeepSeek Harness 运行时不可写');
    }
    const id = randomUUID();
    const message: JsonRpcMessage = { jsonrpc: '2.0', id, method };
    if (params !== undefined) message.params = params;
    return new Promise<unknown>((resolve, reject) => {
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DeepSeek Harness JSON-RPC 请求 ${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          if (timer) clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          if (timer) clearTimeout(timer);
          reject(error);
        },
      });
      this.child!.stdin!.write(`${JSON.stringify(message)}\n`, (error) => {
        if (error) {
          this.pending.delete(id);
          if (timer) clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  async initialize(params: { cwd: string; provider: string; model: string; maxTokens?: number }): Promise<void> {
    const result = await this.request('initialize', params, this.options.requestTimeoutMs);
    if (!isRecord(result)) throw new Error('DeepSeek Harness initialize 返回格式错误');
  }

  async prompt(sessionId: string, contentBlocks: unknown[]): Promise<string> {
    const result = await this.request('session/prompt', { sessionId, contentBlocks }, this.options.requestTimeoutMs);
    if (!isRecord(result) || typeof result.messageId !== 'string') {
      throw new Error('DeepSeek Harness session/prompt 返回格式错误');
    }
    return result.messageId;
  }

  async runTurn(input: string, sessionId: string, onNotification?: (notification: HarnessNotification) => void): Promise<unknown[]> {
    const queue: HarnessNotification[] = [];
    const waiters: Array<(notification: HarnessNotification) => void> = [];
    const events: unknown[] = [];
    let messageId: string | undefined;
    let abortReject: ((error: Error) => void) | null = null;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      abortReject = reject;
      this.abortCurrentTurn = reject;
    });

    const listener = (notification: HarnessNotification) => {
      const waiter = waiters.shift();
      if (waiter) waiter(notification);
      else queue.push(notification);
    };
    this.notificationListeners.add(listener);

    try {
      messageId = await this.prompt(sessionId, [{ type: 'text', text: input }]);
      let received = false;
      while (true) {
        const notification = queue.shift()
          ?? await Promise.race([
            new Promise<HarnessNotification>((resolve) => waiters.push(resolve)),
            abortPromise,
          ]);
        onNotification?.(notification);
        if (notification.method === 'session.event' && notification.params.sessionId === sessionId) {
          const event = notification.params.event;
          if (isRecord(event) && typeof event.type === 'string') {
            events.push(event);
            if (!received && event.type === 'agent/inbox/spliced' && isRecord(event.data)) {
              const inserted = event.data.inserted;
              if (Array.isArray(inserted) && inserted.some((item) => isRecord(item) && item.id === messageId)) {
                received = true;
              }
            }
          }
        }
        if (received && notification.method === 'session.status' && notification.params.sessionId === sessionId && notification.params.status === 'idle') {
          return events;
        }
      }
    } finally {
      this.abortCurrentTurn = null;
      abortReject = null;
      this.notificationListeners.delete(listener);
    }
  }

  async close(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.abortCurrentTurn?.(new Error('DeepSeek Harness 运行时已关闭'));
    this.abortCurrentTurn = null;
    try {
      await this.request('shutdown', undefined, 1000);
    } catch {
      // 忽略关闭握手失败，继续强制回收子进程。
    }
    try {
      if (child.stdin && !child.stdin.destroyed) child.stdin.end();
    } catch {
      // ignore
    }
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      const exited = await Promise.race([
        new Promise<boolean>((resolve) => child.once('exit', () => resolve(true))),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000).unref()),
      ]);
      if (!exited) child.kill('SIGKILL');
    }
    this.child = null;
    this.closed = true;
  }

  /** 同步强杀子进程，供进程退出或看门狗紧急清理使用。 */
  kill(): void {
    const child = this.child;
    if (!child) return;
    const error = new Error('DeepSeek Harness 运行时被强制终止');
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    this.abortCurrentTurn?.(error);
    this.abortCurrentTurn = null;
    for (const listener of this.notificationListeners) {
      try { listener({ method: 'transport.closed', params: { error: error.message } }); } catch { /* ignore */ }
    }
    this.notificationListeners.clear();
    try {
      if (child.stdin && !child.stdin.destroyed) child.stdin.end();
    } catch {
      // ignore
    }
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
    this.child = null;
    this.closed = true;
  }

  private handleLine(line: string): void {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch {
      return;
    }
    if (message.id !== undefined && typeof message.method === 'string') {
      // SDK 协议目前没有 server→client 请求；遇到未知请求直接回错误。
      this.child?.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'method not found' } })}\n`);
      return;
    }
    if (message.id !== undefined) {
      const pending = this.pending.get(String(message.id));
      if (!pending) return;
      this.pending.delete(String(message.id));
      if (message.error) {
        pending.reject(new Error(`DeepSeek Harness JSON-RPC 错误 ${message.error.code ?? ''}: ${message.error.message ?? 'unknown'}`));
      } else {
        pending.resolve(message.result);
      }
      return;
    }
    if (typeof message.method === 'string') {
      const params = isRecord(message.params) ? message.params : {};
      const notification: HarnessNotification = { method: message.method, params };
      for (const listener of [...this.notificationListeners]) {
        try { listener(notification); } catch { /* 单个监听器异常不能破坏 JSON-RPC 读取循环 */ }
      }
    }
  }
}

const harnessRuntimesByJob = new Map<string, Set<HarnessRuntime>>();
const allHarnessRuntimes = new Set<HarnessRuntime>();
let harnessExitHandlerInstalled = false;

function installHarnessExitHandler(): void {
  if (harnessExitHandlerInstalled || typeof process === 'undefined') return;
  harnessExitHandlerInstalled = true;
  process.once('exit', shutdownHarnessRuntimes);
}

function registerHarnessRuntime(jobId: string, runtime: HarnessRuntime): void {
  installHarnessExitHandler();
  allHarnessRuntimes.add(runtime);
  let set = harnessRuntimesByJob.get(jobId);
  if (!set) {
    set = new Set();
    harnessRuntimesByJob.set(jobId, set);
  }
  set.add(runtime);
}

function unregisterHarnessRuntime(runtime: HarnessRuntime): void {
  allHarnessRuntimes.delete(runtime);
  for (const [jobId, set] of harnessRuntimesByJob) {
    if (set.delete(runtime) && set.size === 0) {
      harnessRuntimesByJob.delete(jobId);
    }
  }
}

/** 看门狗判定某个 job 失效时，强杀它关联的 DSH 子进程。 */
export function killHarnessRuntimesForJob(jobId: string): void {
  const set = harnessRuntimesByJob.get(jobId);
  if (!set) return;
  for (const runtime of [...set]) runtime.kill();
}

/** 服务退出/重启时清理所有托管中的 DSH 子进程。 */
export function shutdownHarnessRuntimes(): void {
  for (const runtime of [...allHarnessRuntimes]) runtime.kill();
  harnessRuntimesByJob.clear();
  allHarnessRuntimes.clear();
}

/**
 * 通过 DeepSeek Harness 外部调用协议（stdio JSON-RPC）驱动完整 Agent Loop 的 Provider。
 *
 * 不再直接调用 OpenAI Chat Completions；而是启动 `dsh-jsonrpc-agent`，
 * 复用 DeepSeek Harness 的 Agent、工具调用、会话与事件流。
 * 校验失败时会在同一个 DSH 会话中把校验错误反馈给 Agent 继续修正，
 * 不会重启运行时或让进度回退。
 */
export class HarnessProvider implements LLMProvider {
  protected readonly options: Required<Pick<DeepSeekHarnessProviderOptions, 'timeoutMs' | 'progressIntervalMs' | 'model' | 'maxTokens'>> &
    Omit<DeepSeekHarnessProviderOptions, 'timeoutMs' | 'progressIntervalMs' | 'model' | 'maxTokens'>;

  constructor(options: DeepSeekHarnessProviderOptions = {}) {
    const timeoutMs = options.timeoutMs ?? Number(process.env.LLM_TIMEOUT_MS ?? 300_000);
    const progressIntervalMs = options.progressIntervalMs ?? Number(process.env.LLM_HEARTBEAT_MS ?? 3000);
    this.options = {
      ...options,
      timeoutMs,
      progressIntervalMs,
      model: options.model ?? process.env.DSH_MODEL ?? process.env.LLM_MODEL ?? 'deepseek-v4-flash',
      maxTokens: options.maxTokens ?? Number(process.env.DSH_MAX_TOKENS ?? 49_152),
    };
  }

  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    const maxRetries = request.maxRetries ?? 3;
    return this.generateWithRepair(request, maxRetries);
  }

  private async generateWithRepair<T>(request: StructuredGenerationRequest<T>, maxRetries: number): Promise<T> {
    const timeoutMs = request.timeoutMs ?? this.options.timeoutMs;
    const maxTotalTimeoutMs = request.maxTotalTimeoutMs ?? timeoutMs * 4;
    const heartbeatIntervalMs = request.heartbeatIntervalMs ?? this.options.progressIntervalMs ?? 3000;
    const model = request.model ?? this.options.model;
    const command = this.resolveCommand();
    const hasExplicitArgs = this.options.args !== undefined || Boolean(process.env.DSH_RUNTIME_ARGS);
    const config = hasExplicitArgs ? '' : this.resolveConfig();
    const args = this.resolveArgs(config);
    const runtimeCwd = this.options.runtimeCwd ?? process.cwd();
    const sessionCwd = path.resolve(this.options.cwd ?? path.join(os.tmpdir(), 'paper-court-dsh-workspace'));
    fs.mkdirSync(sessionCwd, { recursive: true });
    const sessionRoot = this.options.sessionRoot ?? process.env.DSH_SESSION_ROOT ?? path.join(os.tmpdir(), 'paper-court-dsh-sessions');
    const sessionId = `paper-court-${randomUUID().replaceAll('-', '')}`;
    const jobId = request.taskId ?? 'unknown';
    const apiKey = this.options.apiKey ?? process.env.DSH_API_KEY ?? process.env.DEEPSEEK_API_KEY ?? process.env.LLM_API_KEY;
    const baseUrl = this.options.baseUrl ?? process.env.DSH_BASE_URL ?? process.env.DEEPSEEK_BASE_URL ?? process.env.LLM_BASE_URL;

    if (!apiKey) throw new Error('DSH_API_KEY / DEEPSEEK_API_KEY / LLM_API_KEY is not configured');

    const runtime = new HarnessRuntime({
      command,
      args,
      cwd: runtimeCwd,
      env: {
        ...process.env,
        DEEPSEEK_API_KEY: apiKey,
        ...(baseUrl ? { DEEPSEEK_BASE_URL: baseUrl } : {}),
        DSH_CWD: sessionCwd,
        DSH_SESSION_ROOT: sessionRoot,
        DSH_SYSTEM_PROMPT: request.systemPrompt,
        DSH_MODEL: model,
        DSH_MAX_TOKENS: String(this.options.maxTokens),
      },
      requestTimeoutMs: timeoutMs,
    });
    registerHarnessRuntime(jobId, runtime);

    let simulatedStageProgress = 0;
    let timedOut = false;
    const startedAt = Date.now();
    const heartbeat = setInterval(() => {
      const now = Date.now();
      simulatedStageProgress = Math.min(90, simulatedStageProgress + 2);
      request.onProgress?.({
        step: request.step ?? 'unknown',
        message: 'DeepSeek Harness Agent 运行中，心跳正常，已续时',
        heartbeat: true,
        ...(request.simulateProgress !== false ? { progress: simulatedStageProgress } : {}),
      });
      if (now - startedAt >= maxTotalTimeoutMs) {
        timedOut = true;
        void runtime.close();
      }
    }, heartbeatIntervalMs);

    const emit = (message: string, progress?: number) => {
      request.onProgress?.({
        step: request.step ?? 'unknown',
        message,
        ...(progress === undefined ? {} : { progress }),
      });
    };
    const toolNames = new Map<string, string>();

    const handleNotification = (notification: HarnessNotification): void => {
      if (notification.params.sessionId !== sessionId) return;
      if (notification.method === 'session.event') {
        const event = notification.params.event;
        if (!isRecord(event) || typeof event.type !== 'string') return;
        if (event.type === 'turn/start') {
          const turn = isRecord(event.data) ? event.data.turn : undefined;
          emit(`DeepSeek Harness Agent 开始第 ${turn ?? '?'} 轮`);
        } else if (event.type === 'tool/call' && isRecord(event.data)) {
          const name = typeof event.data.name === 'string' ? event.data.name : '未知工具';
          if (typeof event.data.callId === 'string') toolNames.set(event.data.callId, name);
          const args = typeof event.data.arguments === 'string' ? truncate(event.data.arguments, 140) : '';
          emit(`Agent 调用工具：${name}${args ? ` — ${args}` : ''}`);
        } else if (event.type === 'tool/result' && isRecord(event.data)) {
          const toolCallId = isRecord(event.data.message)
            ? (Array.isArray(event.data.message.content) && isRecord(event.data.message.content[0])
              ? event.data.message.content[0].toolCallId
              : undefined)
            : undefined;
          const name = typeof toolCallId === 'string' ? (toolNames.get(toolCallId) ?? '工具') : '工具';
          const isError = isRecord(event.data.message)
            ? event.data.message.isError === true || isRecord(event.data.message.content?.[0]) && event.data.message.content[0].isError === true
            : event.data.error !== undefined;
          emit(`工具返回：${name}${isError ? '（执行失败）' : ''}`);
        } else if (event.type === 'assistant/message' && isRecord(event.data)) {
          const text = extractAssistantText([event]);
          if (text) emit(`Agent 输出：${truncate(text, 120)}`);
        } else if (event.type === 'turn/end' && isRecord(event.data)) {
          const reason = isRecord(event.data.reason) ? event.data.reason.kind : event.data.reason;
          emit(`Agent 回合结束：${typeof reason === 'string' ? reason : 'unknown'}`);
        }
      } else if (notification.method === 'session.status' && notification.params.status === 'running') {
        emit('DeepSeek Harness Agent 开始运行');
      }
    };

    const runTurnAndExtract = async (prompt: string): Promise<string> => {
      const events = await runtime.runTurn(prompt, sessionId, handleNotification);
      if (timedOut) {
        throw new Error(`DeepSeek Harness 任务超过总等待上限 ${maxTotalTimeoutMs}ms`);
      }
      const content = extractAssistantText(events);
      if (!content) {
        const tail = events.slice(-3).map((event) => JSON.stringify(event)).join('\n');
        throw new Error(`DeepSeek Harness 未返回文本结果。最后事件：${tail.slice(0, 500)}`);
      }
      return content;
    };

    let lastError: unknown = null;
    try {
      runtime.start();
      await runtime.initialize({
        cwd: sessionCwd,
        provider: 'deepseek-official',
        model,
        maxTokens: this.options.maxTokens,
      });

      let prompt = request.userPrompt;
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        const content = await runTurnAndExtract(prompt);

        let payload: unknown;
        try {
          payload = extractJsonObject(content);
        } catch (error) {
          lastError = error;
          if (attempt === maxRetries) throw error;
          emit(`JSON 解析失败，正在让 Agent 基于上一轮输出继续修正（第 ${attempt + 1} 次）...`);
          prompt = buildRepairPrompt(content, error, true);
          continue;
        }

        try {
          return request.schema.parse(payload);
        } catch (error) {
          lastError = error;
          if (attempt === maxRetries) throw error;
          emit(`生成内容未通过校验，正在让 Agent 基于校验错误继续修正（第 ${attempt + 1} 次）...`);
          prompt = buildRepairPrompt(content, error, false);
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    } finally {
      clearInterval(heartbeat);
      try {
        await runtime.close();
      } finally {
        unregisterHarnessRuntime(runtime);
      }
    }
  }

  private resolveCommand(): string {
    if (process.env.DSH_RUNTIME_ENTRY) {
      return process.platform === 'win32' ? 'node.exe' : 'node';
    }
    return process.env.DSH_RUNTIME_COMMAND ?? 'dsh-jsonrpc-agent';
  }

  private resolveArgs(config: string): string[] {
    if (this.options.args) return this.options.args;
    if (process.env.DSH_RUNTIME_ENTRY) return [process.env.DSH_RUNTIME_ENTRY, config];
    if (process.env.DSH_RUNTIME_ARGS) return process.env.DSH_RUNTIME_ARGS.split(/\s+/).filter(Boolean);
    return [config];
  }

  private resolveConfig(): string {
    if (this.options.config) return this.options.config;
    const fromEnv = process.env.DSH_CORDIS_CONFIG;
    if (!fromEnv) {
      throw new Error(
        '未找到 DeepSeek Harness 运行时配置：请设置 DSH_CORDIS_CONFIG 指向 dsh-jsonrpc-agent 的 cordis.yml，'
        + '或通过 DSH_RUNTIME_COMMAND / DSH_RUNTIME_ARGS 指定完整启动命令。',
      );
    }
    return fromEnv;
  }
}

/**
 * dsh Provider：现在通过 DeepSeek Harness Agent Loop（stdio JSON-RPC）运行，
 * 不再使用原生 OpenAI Chat Completions。
 */
export class DshProvider extends HarnessProvider {
  constructor(options: DeepSeekHarnessProviderOptions = {}) {
    super({
      ...options,
      baseUrl: options.baseUrl ?? process.env.DSH_BASE_URL ?? process.env.DEEPSEEK_BASE_URL,
      apiKey: options.apiKey ?? process.env.DSH_API_KEY ?? process.env.DEEPSEEK_API_KEY ?? process.env.LLM_API_KEY,
      model: options.model ?? process.env.DSH_MODEL ?? process.env.LLM_MODEL ?? 'deepseek-v4-flash',
    });
  }
}

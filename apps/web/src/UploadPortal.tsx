import { useCallback, useEffect, useRef, useState } from 'react';

interface PaperRecord {
  id: string;
  originalName: string;
  status: string;
  error?: string | null;
}

interface JobRecord {
  id: string;
  paperId: string;
  step: string;
  status: string;
  error?: string | null;
  progress?: number;
  message?: string | null;
  heartbeatAt?: string | null;
  log?: string[];
}

interface StreamLine {
  text: string;
  state: 'done' | 'running' | 'error' | 'ready';
}

const STAGE_ORDER = [
  'UPLOADED',
  'PARSING',
  'NORMALIZING',
  'PARSED',
  'EXTRACTING_FACTS',
  'BUILDING_CLAIMS',
  'CLAIMS_BUILT',
  'BUILDING_EVIDENCE',
  'PLANNING_CASE',
  'DESIGNING_PUZZLES',
  'WRITING_SCENES',
  'COMPILING_CASE',
  'SCENES_REPAIR',
  'READY',
] as const;

const STAGE_LABELS: Record<string, string> = {
  UPLOADED: 'PDF 上传完成',
  PARSING: 'MinerU 正在解析 PDF',
  NORMALIZING: '正在整理论文结构',
  PARSED: '论文结构整理完成',
  EXTRACTING_FACTS: '正在抽取论文事实',
  BUILDING_CLAIMS: '正在构建论证图',
  CLAIMS_BUILT: '论证图构建完成',
  BUILDING_EVIDENCE: '正在制作法庭证物',
  PLANNING_CASE: '正在规划案件结构',
  DESIGNING_PUZZLES: '正在设计质证矛盾',
  WRITING_SCENES: '正在撰写法庭剧情',
  COMPILING_CASE: '正在编译 case.json',
  SCENES_REPAIR: '正在根据校验结果返修法庭剧情',
  READY: '法庭准备完成',
  FAILED: '生成失败',
  BUILD_FAILED: '案件校验未通过',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 调试模式：`/upload?debug=1` 时才向后端请求工具调用链日志。 */
const DEBUG_MODE = typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).get('debug') === '1';
const DEBUG_SUFFIX = DEBUG_MODE ? '?debug=1' : '';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text.slice(0, 180)}`);
  }
  return response.json() as Promise<T>;
}

function progressForStep(step: string): number {
  if (step === 'READY') return 100;
  const index = STAGE_ORDER.indexOf(step as (typeof STAGE_ORDER)[number]);
  if (index < 0) return 5;
  return Math.round((index / (STAGE_ORDER.length - 1)) * 100);
}

export function UploadPortal(): React.ReactElement {
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stream, setStream] = useState<StreamLine[]>([]);
  const [heartbeat, setHeartbeat] = useState<string | null>(null);
  const [paper, setPaper] = useState<PaperRecord | null>(null);
  const [job, setJob] = useState<JobRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastStepRef = useRef<string>('');
  const lastLogLengthRef = useRef(0);

  const addLine = useCallback((text: string, state: StreamLine['state'] = 'running') => {
    setStream((prev) => {
      const next = [...prev];
      if (next.length > 0 && next[next.length - 1]?.state === 'running') {
        next[next.length - 1] = { text, state };
      } else {
        next.push({ text, state });
      }
      return next;
    });
  }, []);

  const appendLine = useCallback((text: string, state: StreamLine['state'] = 'done') => {
    setStream((prev) => [...prev, { text, state }]);
  }, []);

  const ensureStageLines = useCallback((targetStep: string) => {
    const currentIndex = STAGE_ORDER.indexOf(targetStep as (typeof STAGE_ORDER)[number]);
    if (currentIndex < 0) return;
    setStream((prev) => {
      const seen = new Set(prev.map((line) => line.text));
      const next = [...prev];
      for (let i = 0; i <= currentIndex; i += 1) {
        const label = STAGE_LABELS[STAGE_ORDER[i]!] ?? STAGE_ORDER[i]!;
        if (!seen.has(label)) {
          const isLast = i === currentIndex;
          next.push({ text: label, state: isLast ? 'running' : 'done' });
        }
      }
      if (next.length > 0) next[next.length - 1] = { ...next[next.length - 1]!, state: 'running' };
      return next;
    });
  }, []);

  const watchJob = useCallback(async (initial: JobRecord) => {
    setJob(initial);
    setRunning(true);
    setError(null);
    lastStepRef.current = initial.step;
    setProgress(initial.progress ?? progressForStep(initial.step));
    setHeartbeat(initial.message?.includes('心跳') ? initial.message : null);
    ensureStageLines(initial.step);
    lastLogLengthRef.current = 0;
    for (const line of initial.log ?? []) appendLine(line, 'done');
    lastLogLengthRef.current = initial.log?.length ?? 0;

    try {
      for (;;) {
        const next = await fetchJson<JobRecord>(`/api/builds/${initial.id}${DEBUG_SUFFIX}`);
        if (next.step !== lastStepRef.current) {
          lastStepRef.current = next.step;
          setProgress(next.progress ?? progressForStep(next.step));
          setHeartbeat(null);
          ensureStageLines(next.step);
        } else if (typeof next.progress === 'number' && next.progress > 0) {
          setProgress(next.progress);
        }
        const newLog = next.log?.slice(lastLogLengthRef.current) ?? [];
        for (const line of newLog) appendLine(line, 'done');
        lastLogLengthRef.current = next.log?.length ?? lastLogLengthRef.current;
        if (next.message) {
          const message = next.message;
          if (message.includes('心跳') || message.includes('续时')) {
            setHeartbeat(message);
          }
        }
        if (next.status === 'FAILED') {
          appendLine(next.error ?? '任务失败', 'error');
          setError(next.error ?? '任务失败');
          break;
        }
        if (next.status === 'SUCCESS') {
          const latestPaper = await fetchJson<PaperRecord>(`/api/papers/${next.paperId}`);
          setPaper(latestPaper);
          if (latestPaper.status === 'READY') {
            setProgress(100);
            addLine('法庭准备完成，可以开始质证', 'ready');
          } else {
            appendLine('任务已结束，但案件校验未通过', 'error');
            setError('BUILD_FAILED：案件校验未通过');
          }
          break;
        }
        await sleep(1500);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      appendLine(message, 'error');
      setError(message);
    } finally {
      setRunning(false);
    }
  }, [addLine, appendLine, ensureStageLines]);

  async function runGeneration(): Promise<void> {
    if (!file || running) return;
    setRunning(true);
    setError(null);
    setPaper(null);
    setJob(null);
    setStream([]);
    setHeartbeat(null);
    lastStepRef.current = '';
    setProgress(2);

    try {
      addLine('正在上传 PDF...', 'running');
      const form = new FormData();
      form.append('file', file);
      const uploaded = await fetchJson<PaperRecord>('/api/papers', { method: 'POST', body: form });
      setPaper(uploaded);
      addLine('PDF 上传完成', 'done');

      addLine('正在启动全流程：解析 → 编译 → 生成案件', 'running');
      const created = await fetchJson<JobRecord>(`/api/papers/${uploaded.id}/pipeline`, { method: 'POST' });
      await watchJob(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addLine(message, 'error');
      setError(message);
      setRunning(false);
    }
  }

  async function runRepair(): Promise<void> {
    if (!paper || running) return;
    setRunning(true);
    setError(null);
    setJob(null);
    setStream([]);
    setHeartbeat(null);
    lastStepRef.current = '';
    setProgress(progressForStep('SCENES_REPAIR'));

    try {
      addLine('正在启动案件返修...', 'running');
      const created = await fetchJson<JobRecord>(`/api/papers/${paper.id}/repair`, { method: 'POST' });
      addLine('返修任务已启动', 'done');
      await watchJob(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addLine(message, 'error');
      setError(message);
      setRunning(false);
    }
  }

  async function runRegenerateScenes(): Promise<void> {
    if (!paper || running) return;
    setRunning(true);
    setError(null);
    setJob(null);
    setStream([]);
    setHeartbeat(null);
    lastStepRef.current = '';
    setProgress(progressForStep('WRITING_SCENES'));

    try {
      addLine('正在使用最新提示词重新生成法庭剧情...', 'running');
      const created = await fetchJson<JobRecord>(`/api/papers/${paper.id}/regenerate-scenes`, { method: 'POST' });
      addLine('剧情重写任务已启动', 'done');
      await watchJob(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addLine(message, 'error');
      setError(message);
      setRunning(false);
    }
  }

  // 刷新页面后自动恢复当前正在运行的任务。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const active = await fetchJson<{ job: JobRecord; paper: PaperRecord }>(`/api/jobs/active${DEBUG_SUFFIX}`);
        if (!cancelled && active) {
          setPaper(active.paper);
          setFile(null);
          await watchJob(active.job);
        }
      } catch {
        // 没有活跃任务时不恢复。
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [watchJob]);

  useEffect(() => {
    if (!paper) return;
    const timer = window.setInterval(() => {
      void fetchJson<PaperRecord>(`/api/papers/${paper.id}`)
        .then((next) => {
          setPaper(next);
          if (next.status === 'READY') {
            setProgress(100);
            addLine('法庭准备完成，可以开始质证', 'ready');
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [paper?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="upload-page">
      <header className="upload-header">
        <div>
          <h1>论文法庭 · 论文生成</h1>
          <p>拖入 PDF，点击生成，自动完成解析、编译与案件组装。</p>
        </div>
        <a className="button" href="/">返回演示案件</a>
      </header>

      {!running ? (
        <>
          <section
            className={`upload-drop ${drag ? 'upload-drop-active' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDrag(false);
              const dropped = event.dataTransfer.files[0];
              if (dropped) setFile(dropped);
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              style={{ display: 'none' }}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <div className="upload-drop-icon">PDF</div>
            <div>{file ? file.name : '点击选择或拖入 PDF 论文'}</div>
          </section>

          <div className="upload-actions upload-actions-center">
            <button className="button button-primary button-large" disabled={!file || running} onClick={runGeneration}>
              生成案件
            </button>
          </div>

          {paper?.status === 'BUILD_FAILED' && (
            <div className="upload-actions upload-actions-center upload-repair">
              <p className="upload-repair-hint">当前案件校验未通过，可以直接基于已生成内容返修，无需重新解析 PDF。</p>
              <button className="button button-large" disabled={running} onClick={runRepair}>
                返修当前案件
              </button>
            </div>
          )}

          {(paper?.status === 'READY' || paper?.status === 'BUILD_FAILED') && (
            <div className="upload-actions upload-actions-center upload-repair">
              <p className="upload-repair-hint">保留现有解析、证物、计划与谜题，使用最新提示词重新生成法庭剧情。</p>
              <button className="button button-large" disabled={running} onClick={runRegenerateScenes}>
                重新生成剧情
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="generation-view">
          <div className="generation-progress-wrap">
            <div className="generation-progress-track">
              <div className="generation-progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="generation-progress-label">{progress}%</div>
          </div>
          {heartbeat && <div className="generation-heartbeat">{heartbeat}</div>}

          <div className="generation-stream">
            {stream.map((line, index) => (
              <div key={`${index}-${line.text}`} className={`generation-stream-line ${line.state}`}>
                {line.text}
              </div>
            ))}
          </div>

          {paper?.status === 'READY' && (
            <a className="button button-primary button-large" href={`/play/${paper.id}`}>
              开始审判
            </a>
          )}
          {error && <div className="upload-error">{error}</div>}
        </div>
      )}
    </div>
  );
}

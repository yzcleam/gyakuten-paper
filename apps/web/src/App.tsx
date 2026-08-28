import { useEffect, useState } from 'react';
import type { GameCase } from '@paper-court/case-schema';
import { loadCase, loadCaseList, type CaseSummary } from './game/api';
import { Game } from './Game';
import { CaseInspector } from './dev/CaseInspector';
import { UploadPortal } from './UploadPortal';

function resolveCaseId(): string {
  const match = window.location.pathname.match(/^\/play\/([a-zA-Z0-9_-]+)/);
  return match?.[1] ?? 'demo';
}

export function App(): React.ReactElement {
  const [caseData, setCaseData] = useState<GameCase | null>(null);
  const [caseList, setCaseList] = useState<CaseSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const pathname = window.location.pathname;
  const inspector = pathname.startsWith('/dev/case-inspector');
  const upload = pathname.startsWith('/upload');
  const caseId = resolveCaseId();

  useEffect(() => {
    if (upload) return;
    let cancelled = false;
    setCaseData(null);
    setError(null);
    loadCase(caseId)
      .then((data) => {
        if (!cancelled) setCaseData(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    loadCaseList().then((list) => {
      if (!cancelled) setCaseList(list);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [caseId, upload]);

  if (upload) return <UploadPortal />;

  if (error) {
    return (
      <div className="boot-error">
        <h1>无法载入案件</h1>
        <p>{error}</p>
        <p>请确认后端服务已启动：pnpm dev</p>
        <p>
          <a href="/upload">上传论文</a> · <a href="/">返回演示案件</a>
        </p>
      </div>
    );
  }

  if (!caseData) {
    return (
      <div className="boot-loading">
        <div className="boot-loading-title">论文法庭</div>
        <p>正在调取案件卷宗……</p>
      </div>
    );
  }

  if (inspector) return <CaseInspector caseData={caseData} />;
  return <Game caseData={caseData} caseList={caseList} />;
}

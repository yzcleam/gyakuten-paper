import { useEffect, useMemo, useState } from 'react';
import type { GameCase } from '@paper-court/case-schema';
import { buildInspectorData } from '@paper-court/game-engine';

interface CaseValidationView {
  status?: string;
  quality?: Record<string, number>;
  errorCount?: number;
  warningCount?: number;
  issues?: Array<{ code: string; severity: string; message: string }>;
}

export function CaseInspector({ caseData }: { caseData: GameCase }): React.ReactElement {
  const inspector = useMemo(() => buildInspectorData(caseData), [caseData]);
  const [validation, setValidation] = useState<CaseValidationView | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/cases/${caseData.metadata.id}/validation`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setValidation(data as CaseValidationView | null);
      })
      .catch(() => setValidation(null));
    return () => {
      cancelled = true;
    };
  }, [caseData.metadata.id]);

  return (
    <div className="inspector-page">
      <header className="inspector-header">
        <div>
          <h1>Case Inspector <span className="inspector-badge">DEV ONLY</span></h1>
          <p>{inspector.title} · {inspector.paperTitle}</p>
          <p>Evidence: {inspector.evidenceCount} · Stages: {inspector.stages.length}</p>
        </div>
        <a href="/" className="button">← 返回游戏</a>
      </header>

      {validation && (
        <section className="inspector-stage">
          <h2>Case Validation <span className={validation.status === 'READY' ? 'inspector-tag inspector-tag-answer' : 'inspector-badge'}> {validation.status}</span></h2>
          <p>
            errors: {validation.errorCount ?? '-'} · warnings: {validation.warningCount ?? '-'}
            {validation.quality && <span> · quality: {JSON.stringify(validation.quality)}</span>}
          </p>
          {validation.issues && validation.issues.length > 0 && (
            <ul>
              {validation.issues.map((issue) => (
                <li key={`${issue.code}-${issue.message}`}>
                  [{issue.severity}] {issue.code}: {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="inspector-evidence">
        <h2>Court Record</h2>
        {caseData.evidence.map((evidence) => (
          <div key={evidence.id} className="inspector-evidence-card">
            <span className="inspector-evidence-id">{evidence.id}</span>
            <strong>{evidence.title}</strong>
            <span className="inspector-muted"> p.{evidence.sourcePages.join(', ')} · {evidence.sourceBlockIds.join(', ')}</span>
          </div>
        ))}
      </div>

      {inspector.stages.map((stage, index) => (
        <section key={stage.stageId} className="inspector-stage">
          <div className="inspector-stage-head">
            <h2>Stage {String(index + 1).padStart(2, '0')} · {stage.title}</h2>
            <span className="inspector-muted">{stage.testimonyTitle}</span>
          </div>
          <p><strong>Learning Goal:</strong> {stage.learningGoal}</p>
          <p><strong>Narrative lines:</strong> {stage.narrativeLineCount} · <strong>Unlocked:</strong> {stage.evidenceUnlocked.map((e) => `${e.evidenceId} ${e.title}`).join(' · ')}</p>
          <p><strong>Answer source pages:</strong> {stage.sourcePages.join(', ')}</p>

          <table className="inspector-table">
            <thead>
              <tr><th>Order</th><th>ID</th><th>Statement</th><th>Press</th><th>Answer</th><th>Correct Evidence</th></tr>
            </thead>
            <tbody>
              {stage.statements.map((statement) => (
                <tr key={statement.id} className={statement.contradiction ? 'inspector-answer-row' : ''}>
                  <td>{statement.order}</td>
                  <td>{statement.id}</td>
                  <td>{statement.text}</td>
                  <td>{statement.hasPress ? <span className="inspector-tag inspector-tag-press">PRESS → {statement.pressEffect}</span> : ''}</td>
                  <td>{statement.contradiction ? <span className="inspector-tag inspector-tag-answer">ANSWER</span> : ''}</td>
                  <td>{statement.contradiction ? statement.evidenceTitles.join(', ') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

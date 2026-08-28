import type { GameSnapshot } from '@paper-court/game-engine';

export function TestimonyIntroOverlay({ snapshot, onAdvance }: { snapshot: GameSnapshot; onAdvance: () => void }): React.ReactElement {
  return (
    <div className="testimony-intro-overlay" onClick={onAdvance}>
      <div className="testimony-intro-title">{snapshot.currentStage?.testimony.title ?? '检方论证'}</div>
      <div className="testimony-intro-subtitle">— 检方论证 · 证言阶段 —</div>
      <div className="testimony-intro-hint">Enter / 点击开始质证</div>
    </div>
  );
}

export function ActionBanner({ type }: { type: 'hold' | 'objection' }): React.ReactElement {
  return (
    <div className={`action-banner action-banner-${type}`}>
      {type === 'hold' ? '等等！' : '异议！'}
    </div>
  );
}

export function GameOverScreen({ snapshot, onRetry }: { snapshot: GameSnapshot; onRetry: () => void }): React.ReactElement {
  const lines = snapshot.caseData.gameOver.dialogue;
  return (
    <div className="game-over-screen" onClick={onRetry}>
      <div className="game-over-inner">
        <h2>游戏结束</h2>
        {lines.map((line) => (
          <p key={line.id ?? line.text} className="game-over-line">{line.text}</p>
        ))}
        <button className="button button-primary" onClick={(event) => { event.stopPropagation(); onRetry(); }}>
          从当前质证重新开始（R）
        </button>
      </div>
    </div>
  );
}

export function EndingSummary({ snapshot, onRestart }: { snapshot: GameSnapshot; onRestart: () => void }): React.ReactElement {
  const summary = snapshot.caseData.ending.summary;
  const rows = [
    ['研究问题', summary.researchQuestion],
    ['理论机制', summary.theoryMechanism],
    ['研究方法', summary.method],
    ['核心结果', summary.coreResults],
    ['结论', summary.conclusion],
  ] as const;

  return (
    <div className="summary-overlay">
      <div className="summary-window">
        <h2>案件完成</h2>
        <div className="summary-paper-title">{snapshot.caseData.metadata.paperTitle}</div>
        <div className="summary-subtitle">论文学习总结</div>
        <div className="summary-rows">
          {rows.map(([label, text]) => (
            <div key={label} className="summary-row">
              <div className="summary-label">{label}</div>
              <div className="summary-text">{text}</div>
            </div>
          ))}
        </div>
        <button className="button button-primary" onClick={onRestart}>回到标题（Enter）</button>
      </div>
    </div>
  );
}

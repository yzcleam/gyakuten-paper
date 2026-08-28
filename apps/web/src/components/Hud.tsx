import type { GameSnapshot } from '@paper-court/game-engine';

export function Hud({ snapshot }: { snapshot: GameSnapshot }): React.ReactElement {
  const max = snapshot.state.maxCredibility;
  const current = snapshot.state.credibility;
  const segments = Array.from({ length: max }, (_, index) => index < current);

  return (
    <div className="hud">
      <div className="hud-stage">
        <span className="hud-stage-index">
          STAGE {snapshot.state.stageIndex + 1}/{snapshot.caseData.stages.length}
        </span>
        <span className="hud-stage-title">{snapshot.currentStage?.title ?? ''}</span>
      </div>
      <div className="hud-credibility" title="可信度：错误指证会扣除">
        <span className="hud-credibility-label">CREDIBILITY</span>
        <span className="hud-credibility-bar">
          {segments.map((filled, index) => (
            <span key={index} className={filled ? 'hp hp-filled' : 'hp hp-empty'}>
              {filled ? '█' : '░'}
            </span>
          ))}
        </span>
      </div>
      <div className="hud-evidence-count">
        法庭记录 <span>{snapshot.availableEvidence.length}/{snapshot.caseData.evidence.length}</span>
      </div>
    </div>
  );
}

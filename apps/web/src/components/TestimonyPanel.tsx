import type { GameSnapshot } from '@paper-court/game-engine';
import { hasContradiction } from '@paper-court/game-engine';
import { RichText } from '../game/richText';

interface TestimonyPanelProps {
  snapshot: GameSnapshot;
  onPrev: () => void;
  onNext: () => void;
  onPress: () => void;
  onCourtRecord: () => void;
}

function speakerName(snapshot: GameSnapshot, speakerId: string): string {
  return snapshot.caseData.characters.find((c) => c.id === speakerId)?.name ?? speakerId;
}

export function TestimonyPanel({ snapshot, onPrev, onNext, onPress, onCourtRecord }: TestimonyPanelProps): React.ReactElement {
  const { activeStatements, currentStatement, state, caseData } = snapshot;
  const currentIndex = state.statementIndex;
  const currentSpeaker = currentStatement?.speaker ?? 'prosecutor';
  const max = state.maxCredibility;
  const current = state.credibility;

  return (
    <div className="cross-panel">
      <div className="cross-credibility">
        <span className="cross-credibility-label">信望</span>
        <div className="cross-credibility-track">
          {Array.from({ length: max }, (_, index) => (
            <span key={index} className={index < current ? 'cross-credibility-cell cross-credibility-filled' : 'cross-credibility-cell'} />
          ))}
        </div>
      </div>

      <button
        className="cross-action-button cross-action-press"
        onClick={onPress}
        disabled={!snapshot.canPress}
      >
        <span className="cross-action-glyph">◉</span>
        <span className="cross-action-text">威慑</span>
        <span className="cross-action-key">P</span>
      </button>

      <button className="cross-action-button cross-action-present" onClick={onCourtRecord}>
        <span className="cross-action-glyph">➤</span>
        <span className="cross-action-text">指证</span>
        <span className="cross-action-key">E</span>
      </button>

      <div className="cross-statement-wrap">
        <button className="cross-nav-button cross-nav-prev" onClick={onPrev} title="上一句">
          ◀
        </button>
        <div className="cross-statement">
          <div className="cross-statement-speaker">{speakerName(snapshot, currentSpeaker)}</div>
          <div className="cross-statement-content">
            <RichText text={currentStatement?.text ?? ''} className="cross-statement-text" />
          </div>
          <div className="cross-statement-dots">
            {activeStatements.map((statement, index) => (
              <span
                key={statement.id}
                className={`cross-statement-dot ${index === currentIndex ? 'cross-statement-dot-current' : ''} ${hasContradiction(statement) ? 'cross-statement-dot-answer' : ''}`}
              />
            ))}
          </div>
        </div>
        <button className="cross-nav-button cross-nav-next" onClick={onNext} title="下一句">
          ▶
        </button>
      </div>
    </div>
  );
}

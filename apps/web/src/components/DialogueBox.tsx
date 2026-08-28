import { useEffect, useRef } from 'react';
import type { Character, DialogueLine } from '@paper-court/case-schema';
import type { GameSnapshot } from '@paper-court/game-engine';
import { RichText } from '../game/richText';
import { useTypewriter } from '../game/useTypewriter';

interface DialogueBoxProps {
  snapshot: GameSnapshot;
  line: DialogueLine | null;
  onAdvance: () => void;
  typewriter?: boolean;
  textClass?: string;
}

function speakerInfo(snapshot: GameSnapshot, line: DialogueLine): Character | null {
  return snapshot.caseData.characters.find((c) => c.id === line.speaker) ?? null;
}

function hasEffect(line: DialogueLine | null, effect: string): boolean {
  if (!line?.effect) return false;
  if (Array.isArray(line.effect)) return line.effect.includes(effect);
  return line.effect === effect;
}

export function DialogueBox({ snapshot, line, onAdvance, typewriter = true, textClass = 'dialogue-text' }: DialogueBoxProps): React.ReactElement | null {
  const speaker = line ? speakerInfo(snapshot, line) : null;
  const tw = useTypewriter(line?.text ?? '', typewriter);
  const lastLineRef = useRef<string>('');
  const justChanged = lastLineRef.current !== (line?.text ?? '');
  lastLineRef.current = line?.text ?? '';

  useEffect(() => {
    if (justChanged) {
      // 新一句开始时重置闪烁箭头
    }
  }, [justChanged]);

  if (!line) return null;

  const done = tw.done;
  const unlockedEvidence = line.evidenceUnlock
    ? snapshot.caseData.evidence.find((e) => e.id === line.evidenceUnlock)
    : null;
  const shakeText = hasEffect(line, 'shake');
  const colorName = speaker?.color;

  return (
    <div
      className={`dialogue-box ${snapshot.state.phase === 'wrong_present' ? 'dialogue-box-wrong' : ''}`}
      onClick={() => {
        if (!done) {
          tw.complete();
        } else {
          onAdvance();
        }
      }}
    >
      {speaker && (
        <div className="name-box" style={{ borderColor: colorName }}>
          <span className="speaker-name">{speaker.name}</span>
          {speaker.title && <span className="speaker-title">{speaker.title}</span>}
        </div>
      )}
      <div className={`dialogue-text-area ${shakeText ? 'dialogue-text-shake' : ''}`}>
        <RichText text={line.text} visibleChars={typewriter ? tw.visibleChars : undefined} className={textClass} />
        {unlockedEvidence && (
          <span className="evidence-unlock-toast">◆ 已加入法庭记录：{unlockedEvidence.title}</span>
        )}
      </div>
      {done && (
        <div className="next-arrow" aria-hidden="true">
          <span className="next-arrow-icon">▶</span>
        </div>
      )}
    </div>
  );
}

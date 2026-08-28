import { useEffect, useMemo, useState } from 'react';
import type { Evidence } from '@paper-court/case-schema';
import type { GameSnapshot } from '@paper-court/game-engine';
import { resolveEvidenceImage } from '../game/evidenceImage';
import { Formula } from './Formula';

function defaultEvidenceIcon(category: Evidence['category']): string {
  return `/api/cases/demo/assets/icons/${category}.svg`;
}

interface CourtRecordOverlayProps {
  snapshot: GameSnapshot;
  onSelect: (evidenceId: string) => void;
  onClose: () => void;
  onPresent: () => void;
}

function PaperEvidenceDetail({ evidence, snapshot }: { evidence: Evidence; snapshot: GameSnapshot }): React.ReactElement {
  const icon = resolveEvidenceImage(evidence, snapshot.caseData, 'detail') ?? defaultEvidenceIcon(evidence.category);

  return (
    <div className="cr-paper cr-paper-simple">
      <div className="cr-paper-left">
        <div className="cr-paper-image">
          {evidence.asset?.type === 'formula' && evidence.asset.latex ? (
            <Formula latex={evidence.asset.latex} block />
          ) : (
            <img src={icon} alt={evidence.title} />
          )}
        </div>
      </div>
      <div className="cr-paper-right">
        <div className="cr-evidence-title">{evidence.title}</div>
        <p className="cr-evidence-short">{evidence.shortDescription}</p>
      </div>
    </div>
  );
}

function ProfilesView({ snapshot, onBack }: { snapshot: GameSnapshot; onBack: () => void }): React.ReactElement {
  return (
    <div className="cr-profiles">
      <div className="cr-profiles-header">人物档案</div>
      <div className="cr-profiles-grid">
        {snapshot.caseData.characters.map((character) => (
          <div key={character.id} className="cr-profile-card">
            <div className="cr-profile-color" style={{ background: character.color }} />
            <div className="cr-profile-name">{character.name}</div>
            <div className="cr-profile-role">{character.title ?? character.role}</div>
          </div>
        ))}
      </div>
      <button className="cr-foot-button" onClick={onBack}>返回证物档案</button>
    </div>
  );
}

export function CourtRecordOverlay({ snapshot, onSelect, onClose, onPresent }: CourtRecordOverlayProps): React.ReactElement {
  const { availableEvidence, selectedEvidence } = snapshot;
  const [tab, setTab] = useState<'evidence' | 'profiles'>('evidence');
  const canPresent = snapshot.canPresent;

  // 进入证物界面时，确保默认选中第一个已获得证物；仅当没有证物时才显示空页面。
  useEffect(() => {
    const first = availableEvidence[0];
    if (first && !selectedEvidence) {
      onSelect(first.id);
    }
  }, [availableEvidence, selectedEvidence, onSelect]);

  const displayedEvidence = selectedEvidence ?? availableEvidence[0] ?? null;

  const selectedIndex = useMemo(
    () => (displayedEvidence ? availableEvidence.findIndex((e) => e.id === displayedEvidence.id) : 0),
    [availableEvidence, displayedEvidence],
  );

  const gotoRelative = (delta: number) => {
    if (availableEvidence.length === 0) return;
    const next = availableEvidence[(selectedIndex + delta + availableEvidence.length) % availableEvidence.length]!;
    onSelect(next.id);
  };

  return (
    <div className="court-record-overlay">
      <div className="court-record-window">
        <div className="cr-topbar">
          <div className="cr-mode-badge">{canPresent ? '证言中' : '浏览中'}</div>
          <div className="cr-title-label">证物档案</div>
          <button className="cr-close-button" onClick={onClose} title="关闭">✕</button>
        </div>

        {tab === 'evidence' ? (
          <>
            {displayedEvidence ? (
              <PaperEvidenceDetail evidence={displayedEvidence} snapshot={snapshot} />
            ) : (
              <div className="cr-empty">尚未获得证物。</div>
            )}

            <div className="cr-tray">
              <button className="cr-tray-arrow" onClick={() => gotoRelative(-1)} title="上一个证物">◀</button>
              <div className="cr-tray-items">
                {availableEvidence.map((evidence, index) => {
                  const thumbImage = resolveEvidenceImage(evidence, snapshot.caseData, 'thumbnail');
                  return (
                    <button
                      key={evidence.id}
                      className={`cr-thumb ${selectedEvidence?.id === evidence.id ? 'cr-thumb-selected' : ''}`}
                      onClick={() => onSelect(evidence.id)}
                      title={evidence.title}
                    >
                      {evidence.asset?.type === 'formula' && evidence.asset.latex ? (
                        <span className="cr-thumb-icon">ƒ</span>
                      ) : thumbImage ? (
                        <img src={thumbImage} alt={evidence.title} />
                      ) : (
                        <span className="cr-thumb-icon">▤</span>
                      )}
                      <span className="cr-thumb-name">{String(index + 1).padStart(2, '0')}</span>
                    </button>
                  );
                })}
              </div>
              <button className="cr-tray-arrow" onClick={() => gotoRelative(1)} title="下一个证物">▶</button>
            </div>

            <div className="cr-footer">
              <button className="cr-foot-button" onClick={onClose}>返回</button>
              <button className="cr-foot-button" onClick={() => setTab('profiles')}>人物档案</button>
              {canPresent && (
                <button className="cr-foot-button cr-foot-present" onClick={onPresent}>
                  指证（C）
                </button>
              )}
            </div>
          </>
        ) : (
          <ProfilesView snapshot={snapshot} onBack={() => setTab('evidence')} />
        )}
      </div>
    </div>
  );
}

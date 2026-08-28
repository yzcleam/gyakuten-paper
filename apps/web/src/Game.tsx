import { useState } from 'react';
import type { GameCase } from '@paper-court/case-schema';
import { useGameEngine } from './game/useGameEngine';
import { useKeyboard } from './game/useKeyboard';
import { CourtStage } from './components/CourtStage';
import { DialogueBox } from './components/DialogueBox';
import { TestimonyPanel } from './components/TestimonyPanel';
import { CourtRecordOverlay } from './components/CourtRecordOverlay';
import { TitleScreen } from './components/TitleScreen';
import { TopBar, HelpOverlay } from './components/TopBar';
import { ActionBanner, EndingSummary, GameOverScreen, TestimonyIntroOverlay } from './components/Transitions';
import { EvidenceFlash } from './components/EvidenceFlash';
import type { CaseSummary } from './game/api';

export function Game({ caseData, caseList = [] }: { caseData: GameCase; caseList?: CaseSummary[] }): React.ReactElement {
  const { snapshot, dispatch, restart, clearSave, saveGame, loadGame, returnToTitle, hasSave } = useGameEngine(caseData);
  useKeyboard(snapshot, dispatch);
  const { phase } = snapshot.state;
  const [showHelp, setShowHelp] = useState(false);

  const advance = () => dispatch({ type: 'ADVANCE' });
  const selected = snapshot.selectedEvidence;
  const line = snapshot.currentLine;
  const showTopBar = !['title', 'summary', 'game_over'].includes(phase);
  const showDialogue =
    line !== null && ['case_intro', 'narrative', 'press_sequence', 'wrong_present', 'correct_present', 'ending'].includes(phase);

  return (
    <div className="game-root">
      <div className="game-viewport">
        {phase === 'title' ? (
          <TitleScreen
            snapshot={snapshot}
            hasSave={hasSave}
            cases={caseList}
            onStart={() => dispatch({ type: 'START' })}
            onContinue={loadGame}
          />
        ) : (
          <>
            <div className="court-scene">
              <CourtStage snapshot={snapshot} />

              {showTopBar && (
                <TopBar
                  courtRecordEnabled={true}
                  onCourtRecord={() => dispatch({ type: 'OPEN_COURT_RECORD' })}
                  onOptions={() => setShowHelp(true)}
                />
              )}

              {phase === 'testimony_intro' && <TestimonyIntroOverlay snapshot={snapshot} onAdvance={advance} />}

              {phase === 'cross_examination' && (
                <TestimonyPanel
                  snapshot={snapshot}
                  onPrev={() => dispatch({ type: 'PREV_STATEMENT' })}
                  onNext={() => dispatch({ type: 'NEXT_STATEMENT' })}
                  onPress={() => dispatch({ type: 'PRESS' })}
                  onCourtRecord={() => dispatch({ type: 'OPEN_COURT_RECORD' })}
                />
              )}

              {showDialogue && (
                <div className="bottom-panel">
                  {phase === 'correct_present' && selected && <EvidenceFlash evidence={selected} caseData={caseData} />}
                  <DialogueBox
                    snapshot={snapshot}
                    line={line}
                    onAdvance={advance}
                    textClass="dialogue-text narrative-text"
                  />
                </div>
              )}

              {phase === 'press_sequence' && <ActionBanner type="hold" />}
              {phase === 'correct_present' && <ActionBanner type="objection" />}

              {phase === 'evidence_menu' && (
                <CourtRecordOverlay
                  snapshot={snapshot}
                  onSelect={(evidenceId) => dispatch({ type: 'SELECT_EVIDENCE', evidenceId })}
                  onClose={() => dispatch({ type: 'CLOSE_COURT_RECORD' })}
                  onPresent={() => dispatch({ type: 'PRESENT' })}
                />
              )}
            </div>

            {phase === 'game_over' && (
              <GameOverScreen snapshot={snapshot} onRetry={() => dispatch({ type: 'RETRY_STAGE' })} />
            )}

            {phase === 'summary' && (
              <EndingSummary snapshot={snapshot} onRestart={() => { clearSave(); restart(); }} />
            )}

            {showHelp && (
              <HelpOverlay
                hasSave={hasSave}
                onClose={() => setShowHelp(false)}
                onSave={() => {
                  saveGame();
                  setShowHelp(false);
                }}
                onLoad={() => {
                  loadGame();
                  setShowHelp(false);
                }}
                onReturnToTitle={() => {
                  returnToTitle();
                  setShowHelp(false);
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

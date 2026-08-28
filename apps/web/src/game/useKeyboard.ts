import { useEffect } from 'react';
import type { EngineEvent } from '@paper-court/game-engine';
import type { GameSnapshot } from '@paper-court/game-engine';

export function useKeyboard(snapshot: GameSnapshot, dispatch: (event: EngineEvent) => void): void {
  useEffect(() => {
    const { phase } = snapshot.state;

    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat) return;

      switch (phase) {
        case 'title':
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            dispatch({ type: 'START' });
          }
          break;

        case 'case_intro':
        case 'narrative':
        case 'press_sequence':
        case 'wrong_present':
        case 'correct_present':
        case 'ending':
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            dispatch({ type: 'ADVANCE' });
          } else if (event.key === 'e' || event.key === 'E' || event.key === 'c' || event.key === 'C') {
            event.preventDefault();
            dispatch({ type: 'OPEN_COURT_RECORD' });
          }
          break;

        case 'testimony_intro':
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            dispatch({ type: 'ADVANCE' });
          } else if (event.key === 'e' || event.key === 'E' || event.key === 'c' || event.key === 'C') {
            event.preventDefault();
            dispatch({ type: 'OPEN_COURT_RECORD' });
          }
          break;

        case 'cross_examination':
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            dispatch({ type: 'NEXT_STATEMENT' });
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            dispatch({ type: 'PREV_STATEMENT' });
          } else if (event.key === 'p' || event.key === 'P') {
            event.preventDefault();
            dispatch({ type: 'PRESS' });
          } else if (event.key === 'e' || event.key === 'E' || event.key === 'c' || event.key === 'C') {
            event.preventDefault();
            dispatch({ type: 'OPEN_COURT_RECORD' });
          }
          break;

        case 'evidence_menu':
          if (event.key === 'Escape') {
            event.preventDefault();
            dispatch({ type: 'CLOSE_COURT_RECORD' });
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
            event.preventDefault();
            const available = snapshot.availableEvidence;
            if (available.length > 0) {
              const currentIndex = available.findIndex((e) => e.id === snapshot.state.selectedEvidenceId);
              const next = available[(currentIndex + 1 + available.length) % available.length]!;
              dispatch({ type: 'SELECT_EVIDENCE', evidenceId: next.id });
            }
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
            event.preventDefault();
            const available = snapshot.availableEvidence;
            if (available.length > 0) {
              const currentIndex = available.findIndex((e) => e.id === snapshot.state.selectedEvidenceId);
              const prev = available[(currentIndex - 1 + available.length) % available.length]!;
              dispatch({ type: 'SELECT_EVIDENCE', evidenceId: prev.id });
            }
          } else if (event.key === 'Enter') {
            event.preventDefault();
            if (!snapshot.state.selectedEvidenceId && snapshot.availableEvidence[0]) {
              dispatch({ type: 'SELECT_EVIDENCE', evidenceId: snapshot.availableEvidence[0].id });
            }
          } else if (event.key === 'c' || event.key === 'C') {
            if (snapshot.canPresent) {
              event.preventDefault();
              dispatch({ type: 'PRESENT' });
            }
          }
          break;

        case 'game_over':
          if (event.key === 'r' || event.key === 'R' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            dispatch({ type: 'RETRY_STAGE' });
          }
          break;

        case 'summary':
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            dispatch({ type: 'RESTART' });
          }
          break;

        default:
          break;
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snapshot, dispatch]);
}

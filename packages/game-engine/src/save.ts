import type { GameCase } from '@paper-court/case-schema';

import type { GameSnapshot, RuntimePhase, RuntimeState } from './types.js';

export const SAVE_VERSION = 'paper-court-save-v1';

export interface SaveData {
  version: string;
  caseId: string;
  stageId: string;
  state: RuntimePhase;
  stageIndex: number;
  dialogueIndex: number;
  statementIndex: number;
  courtRecordReturnPhase?: RuntimePhase | null;
  courtRecordReturnDialogueIndex?: number;
  courtRecordReturnStatementIndex?: number;
  courtRecordCanPresent?: boolean;
  acquiredEvidenceIds: string[];
  credibility: number;
  pressedStatementIds: string[];
  appendedStatementIds: string[];
  replacedStatementIds: string[];
  completedStageIds: string[];
}

export function serializeSave(snapshot: GameSnapshot): SaveData {
  const { state } = snapshot;
  return {
    version: SAVE_VERSION,
    caseId: state.caseId,
    stageId: snapshot.currentStage?.id ?? '',
    state: state.phase,
    stageIndex: state.stageIndex,
    dialogueIndex: state.dialogueIndex,
    statementIndex: state.statementIndex,
    acquiredEvidenceIds: [...state.acquiredEvidenceIds],
    credibility: state.credibility,
    pressedStatementIds: [...state.pressedStatementIds],
    appendedStatementIds: [...state.appendedStatementIds],
    replacedStatementIds: [...state.replacedStatementIds],
    completedStageIds: [...state.completedStageIds],
    courtRecordReturnPhase: state.courtRecordReturnPhase ?? null,
    courtRecordReturnDialogueIndex: state.courtRecordReturnDialogueIndex ?? 0,
    courtRecordReturnStatementIndex: state.courtRecordReturnStatementIndex ?? 0,
    courtRecordCanPresent: state.courtRecordCanPresent ?? false,
  };
}

function isRuntimePhase(value: string): value is RuntimePhase {
  return (
    value === 'title' ||
    value === 'case_intro' ||
    value === 'narrative' ||
    value === 'testimony_intro' ||
    value === 'cross_examination' ||
    value === 'press_sequence' ||
    value === 'evidence_menu' ||
    value === 'wrong_present' ||
    value === 'correct_present' ||
    value === 'ending' ||
    value === 'summary' ||
    value === 'game_over'
  );
}

export function restoreSave(caseData: GameCase, data: SaveData): RuntimeState | null {
  if (data.version !== SAVE_VERSION) return null;
  if (data.caseId !== caseData.metadata.id) return null;
  if (!isRuntimePhase(data.state)) return null;

  const stageIndex = Math.max(0, Math.min(caseData.stages.length - 1, data.stageIndex));
  const initialCredibility = caseData.rules?.credibility ?? 5;
  const credibility = Math.max(0, Math.min(initialCredibility, data.credibility));

  return {
    caseId: data.caseId,
    phase: data.state,
    stageIndex,
    dialogueIndex: Math.max(0, data.dialogueIndex),
    statementIndex: Math.max(0, data.statementIndex),
    selectedEvidenceId: null,
    activePressStatementId: null,
    acquiredEvidenceIds: [...new Set(data.acquiredEvidenceIds)],
    credibility,
    maxCredibility: initialCredibility,
    pressedStatementIds: [...new Set(data.pressedStatementIds)],
    appendedStatementIds: [...new Set(data.appendedStatementIds)],
    replacedStatementIds: [...new Set(data.replacedStatementIds)],
    completedStageIds: [...new Set(data.completedStageIds)],
    gameOver: data.state === 'game_over',
    complete: data.state === 'summary',
  };
}

/** 存档读取后把 statementIndex 夹到当前证言范围内。 */
export function clampStatementIndex(state: RuntimeState, statementCount: number): RuntimeState {
  if (statementCount <= 0) return { ...state, statementIndex: 0 };
  return { ...state, statementIndex: Math.max(0, Math.min(state.statementIndex, statementCount - 1)) };
}

import type { DialogueLine, Evidence, GameCase, TestimonyStatement, TrialStage } from '@paper-court/case-schema';

export const RUNTIME_PHASES = [
  'title',
  'case_intro',
  'narrative',
  'testimony_intro',
  'cross_examination',
  'press_sequence',
  'evidence_menu',
  'wrong_present',
  'correct_present',
  'ending',
  'summary',
  'game_over',
] as const;

export type RuntimePhase = (typeof RUNTIME_PHASES)[number];

export interface RuntimeState {
  caseId: string;
  phase: RuntimePhase;
  stageIndex: number;
  dialogueIndex: number;
  statementIndex: number;
  selectedEvidenceId: string | null;
  activePressStatementId: string | null;
  courtRecordReturnPhase?: RuntimePhase | null;
  courtRecordReturnDialogueIndex?: number;
  courtRecordReturnStatementIndex?: number;
  courtRecordCanPresent?: boolean;
  acquiredEvidenceIds: string[];
  credibility: number;
  maxCredibility: number;
  pressedStatementIds: string[];
  appendedStatementIds: string[];
  replacedStatementIds: string[];
  completedStageIds: string[];
  gameOver: boolean;
  complete: boolean;
}

export type EngineEvent =
  | { type: 'START' }
  | { type: 'ADVANCE' }
  | { type: 'NEXT_STATEMENT' }
  | { type: 'PREV_STATEMENT' }
  | { type: 'PRESS' }
  | { type: 'OPEN_COURT_RECORD' }
  | { type: 'CLOSE_COURT_RECORD' }
  | { type: 'SELECT_EVIDENCE'; evidenceId: string }
  | { type: 'PRESENT' }
  | { type: 'RETRY_STAGE' }
  | { type: 'RESTART' };

export type DialogueSequenceKind =
  | 'opening'
  | 'narrative'
  | 'press'
  | 'wrong_present'
  | 'resolution'
  | 'ending'
  | 'game_over';

export interface GameSnapshot {
  caseData: GameCase;
  state: RuntimeState;
  currentStage: TrialStage | null;
  activeStatements: TestimonyStatement[];
  currentStatement: TestimonyStatement | null;
  dialogueSequence: DialogueLine[] | null;
  dialogueSequenceKind: DialogueSequenceKind | null;
  currentLine: DialogueLine | null;
  availableEvidence: Evidence[];
  selectedEvidence: Evidence | null;
  canPress: boolean;
  canPresent: boolean;
  stageProgress: number;
  titleScreen: GameCase['opening']['titleScreen'];
}

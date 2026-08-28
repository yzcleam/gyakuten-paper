import type { DialogueLine, GameCase, TrialStage } from '@paper-court/case-schema';
import { nextIndex, prevIndex, wrapIndex } from '@paper-court/shared';
import { findStatementIndex, getActiveStatements, hasContradiction, isCorrectPresent } from './testimony.js';
import type { DialogueSequenceKind, EngineEvent, GameSnapshot, RuntimeState } from './types.js';
import { RUNTIME_PHASES } from './types.js';

function withDefaults(partial: Partial<RuntimeState>): RuntimeState {
  return {
    caseId: '',
    phase: 'title',
    stageIndex: 0,
    dialogueIndex: 0,
    statementIndex: 0,
    selectedEvidenceId: null,
    activePressStatementId: null,
    courtRecordReturnPhase: null,
    courtRecordReturnDialogueIndex: 0,
    courtRecordReturnStatementIndex: 0,
    courtRecordCanPresent: false,
    acquiredEvidenceIds: [],
    credibility: 5,
    maxCredibility: 5,
    pressedStatementIds: [],
    appendedStatementIds: [],
    replacedStatementIds: [],
    completedStageIds: [],
    gameOver: false,
    complete: false,
    ...partial,
  };
}

function applyEvidenceUnlock(state: RuntimeState, line: DialogueLine | null): RuntimeState {
  if (!line?.evidenceUnlock) return state;
  if (state.acquiredEvidenceIds.includes(line.evidenceUnlock)) return state;
  return { ...state, acquiredEvidenceIds: [...state.acquiredEvidenceIds, line.evidenceUnlock] };
}

function currentLineForPhase(caseData: GameCase, state: RuntimeState): DialogueLine | null {
  const sequence = dialogueSequenceForPhase(caseData, state);
  if (!sequence) return null;
  return sequence[Math.min(state.dialogueIndex, sequence.length - 1)] ?? null;
}

function dialogueSequenceForPhase(caseData: GameCase, state: RuntimeState): DialogueLine[] | null {
  const stage = caseData.stages[state.stageIndex] ?? null;
  switch (state.phase) {
    case 'case_intro':
      return caseData.opening.dialogue;
    case 'narrative':
      return stage?.narrative ?? null;
    case 'press_sequence': {
      const statement = stage?.testimony.statements.find((s) => s.id === state.activePressStatementId);
      return statement?.press?.dialogue ?? null;
    }
    case 'wrong_present':
      return caseData.wrongPresent.dialogue;
    case 'correct_present': {
      if (!stage) return null;
      return [
        ...stage.resolution.defenseExplanation,
        ...stage.resolution.prosecutorReaction,
        ...(stage.resolution.judgeReaction ?? []),
      ];
    }
    case 'ending':
      return caseData.ending.dialogue;
    case 'game_over':
      return caseData.gameOver.dialogue;
    default:
      return null;
  }
}

function dialogueKindForPhase(state: RuntimeState): DialogueSequenceKind | null {
  switch (state.phase) {
    case 'case_intro':
      return 'opening';
    case 'narrative':
      return 'narrative';
    case 'press_sequence':
      return 'press';
    case 'wrong_present':
      return 'wrong_present';
    case 'correct_present':
      return 'resolution';
    case 'ending':
      return 'ending';
    case 'game_over':
      return 'game_over';
    default:
      return null;
  }
}

function moveToLine(state: RuntimeState, sequenceLength: number, nextPhase: RuntimeState['phase']): RuntimeState {
  if (sequenceLength <= 0) return { ...state, phase: nextPhase, dialogueIndex: 0 };
  return { ...state, dialogueIndex: Math.min(state.dialogueIndex, sequenceLength - 1) };
}

function enterStageNarrative(state: RuntimeState, stage: TrialStage | undefined, caseData: GameCase): RuntimeState {
  if (!stage) return { ...state, phase: 'ending', dialogueIndex: 0 };
  const next: RuntimeState = {
    ...state,
    phase: 'narrative',
    stageIndex: caseData.stages.findIndex((s) => s.id === stage.id),
    dialogueIndex: 0,
    statementIndex: 0,
    selectedEvidenceId: null,
    activePressStatementId: null,
  };
  return applyEvidenceUnlock(next, stage.narrative[0] ?? null);
}

function enterTestimonyIntro(state: RuntimeState): RuntimeState {
  return { ...state, phase: 'testimony_intro', dialogueIndex: 0, statementIndex: 0 };
}

function pressStatementForEffect(stage: TrialStage, statementId: string) {
  return stage.testimony.statements.find((s) => s.id === statementId)?.press ?? null;
}

function applyPressEffect(caseData: GameCase, state: RuntimeState): RuntimeState {
  const stage = caseData.stages[state.stageIndex];
  if (!stage) return { ...state, phase: 'cross_examination', activePressStatementId: null };

  const press = pressStatementForEffect(stage, state.activePressStatementId ?? '');
  const pressedId = state.activePressStatementId;
  let next: RuntimeState = {
    ...state,
    phase: 'cross_examination',
    dialogueIndex: 0,
    activePressStatementId: null,
    pressedStatementIds: pressedId && !state.pressedStatementIds.includes(pressedId)
      ? [...state.pressedStatementIds, pressedId]
      : state.pressedStatementIds,
  };

  const effect = press?.effect;
  if (!effect) return next;

  if (effect.type === 'append_statement') {
    const alreadyAppended = state.appendedStatementIds.includes(effect.statement.id);
    const appendedStatementIds = alreadyAppended
      ? state.appendedStatementIds
      : [...state.appendedStatementIds, effect.statement.id];
    next = { ...next, appendedStatementIds };
    const statements = getActiveStatements(stage, next);
    next = { ...next, statementIndex: findStatementIndex(statements, effect.statement.id) };
    return next;
  }

  if (effect.type === 'replace_statement') {
    const replacedStatementIds = state.replacedStatementIds.includes(effect.targetStatementId)
      ? state.replacedStatementIds
      : [...state.replacedStatementIds, effect.targetStatementId];
    next = { ...next, replacedStatementIds };
    const statements = getActiveStatements(stage, next);
    next = { ...next, statementIndex: findStatementIndex(statements, effect.statement.id) };
    return next;
  }

  if (effect.type === 'unlock_evidence') {
    if (!state.acquiredEvidenceIds.includes(effect.evidenceId)) {
      next = { ...next, acquiredEvidenceIds: [...state.acquiredEvidenceIds, effect.evidenceId] };
    }
    return next;
  }

  return next;
}

function resolvePresent(caseData: GameCase, state: RuntimeState): RuntimeState {
  const stage = caseData.stages[state.stageIndex];
  if (!stage || !state.selectedEvidenceId) return { ...state, phase: 'cross_examination' };

  const statements = getActiveStatements(stage, state);
  const current = statements[state.statementIndex] ?? null;
  const correct = isCorrectPresent(current, state.selectedEvidenceId);

  if (correct) {
    return { ...state, phase: 'correct_present', dialogueIndex: 0 };
  }

  const penalty = caseData.wrongPresent.penalty;
  return {
    ...state,
    phase: 'wrong_present',
    dialogueIndex: 0,
    credibility: Math.max(0, state.credibility - penalty),
  };
}

function retryCurrentStage(caseData: GameCase, state: RuntimeState): RuntimeState {
  const stage = caseData.stages[state.stageIndex];
  if (!stage) return state;

  const pressStatements = stage.testimony.statements.filter((s) => s.press);
  const pressIds = new Set(pressStatements.map((s) => s.id));
  const appendIds = new Set(
    pressStatements
      .flatMap((s) => (s.press?.effect.type === 'append_statement' ? [s.press.effect.statement.id] : [])),
  );
  const replaceTargetIds = new Set(
    pressStatements.flatMap((s) => (s.press?.effect.type === 'replace_statement' ? [s.press.effect.targetStatementId] : [])),
  );

  return {
    ...state,
    phase: 'testimony_intro',
    dialogueIndex: 0,
    statementIndex: 0,
    selectedEvidenceId: null,
    activePressStatementId: null,
    credibility: state.maxCredibility,
    gameOver: false,
    pressedStatementIds: state.pressedStatementIds.filter((id) => !pressIds.has(id)),
    appendedStatementIds: state.appendedStatementIds.filter((id) => !appendIds.has(id)),
    replacedStatementIds: state.replacedStatementIds.filter((id) => !replaceTargetIds.has(id)),
  };
}

function completeCurrentStage(caseData: GameCase, state: RuntimeState): RuntimeState {
  const stage = caseData.stages[state.stageIndex];
  if (!stage) return { ...state, phase: 'ending', dialogueIndex: 0 };

  const completedStageIds = state.completedStageIds.includes(stage.id)
    ? state.completedStageIds
    : [...state.completedStageIds, stage.id];

  const nextStageId = stage.resolution.nextStageId ?? caseData.stages[state.stageIndex + 1]?.id ?? null;
  const nextIndex = caseData.stages.findIndex((s) => s.id === nextStageId);

  if (nextStageId && nextIndex >= 0) {
    return enterStageNarrative(
      { ...state, completedStageIds, stageIndex: nextIndex },
      caseData.stages[nextIndex],
      caseData,
    );
  }

  return { ...state, completedStageIds, phase: 'ending', dialogueIndex: 0, selectedEvidenceId: null };
}

function advanceDialogue(caseData: GameCase, state: RuntimeState): RuntimeState {
  const sequence = dialogueSequenceForPhase(caseData, state);
  if (!sequence || sequence.length === 0) return state;

  const lastIndex = sequence.length - 1;
  const line = currentLineForPhase(caseData, state);

  if (state.dialogueIndex < lastIndex) {
    const nextIndex = state.dialogueIndex + 1;
    const next: RuntimeState = { ...state, dialogueIndex: nextIndex };
    return applyEvidenceUnlock(next, sequence[nextIndex] ?? null);
  }

  switch (state.phase) {
    case 'case_intro': {
      const firstStage = caseData.stages[0];
      return firstStage
        ? enterStageNarrative({ ...state, stageIndex: 0 }, firstStage, caseData)
        : { ...state, phase: 'ending', dialogueIndex: 0 };
    }
    case 'narrative': {
      const stage = caseData.stages[state.stageIndex];
      return stage ? enterTestimonyIntro(state) : { ...state, phase: 'ending', dialogueIndex: 0 };
    }
    case 'press_sequence':
      return applyPressEffect(caseData, state);
    case 'wrong_present':
      if (state.credibility <= 0) {
        return { ...state, phase: 'game_over', dialogueIndex: 0, gameOver: true, selectedEvidenceId: null };
      }
      return { ...state, phase: 'cross_examination', dialogueIndex: 0, selectedEvidenceId: null };
    case 'correct_present':
      return completeCurrentStage(caseData, state);
    case 'ending':
      return { ...state, phase: 'summary', dialogueIndex: 0, complete: true };
    case 'game_over':
      return state;
    default:
      return state;
  }
}

export class TrialEngine {
  readonly caseData: GameCase;

  constructor(caseData: GameCase) {
    this.caseData = caseData;
  }

  createInitialState(): RuntimeState {
    const credibility = this.caseData.rules?.credibility ?? 5;
    return withDefaults({
      caseId: this.caseData.metadata.id,
      credibility,
      maxCredibility: credibility,
    });
  }

  transition(state: RuntimeState, event: EngineEvent): RuntimeState {
    switch (event.type) {
      case 'START':
        if (state.phase !== 'title') return state;
        return { ...state, phase: 'case_intro', dialogueIndex: 0, statementIndex: 0 };

      case 'ADVANCE': {
        if (state.phase === 'testimony_intro') {
          return { ...state, phase: 'cross_examination', dialogueIndex: 0 };
        }
        if (state.phase === 'summary') {
          return this.createInitialState();
        }
        return advanceDialogue(this.caseData, state);
      }

      case 'NEXT_STATEMENT': {
        if (state.phase !== 'cross_examination') return state;
        const stage = this.caseData.stages[state.stageIndex];
        if (!stage) return state;
        const statements = getActiveStatements(stage, state);
        return { ...state, statementIndex: nextIndex(state.statementIndex, statements.length) };
      }

      case 'PREV_STATEMENT': {
        if (state.phase !== 'cross_examination') return state;
        const stage = this.caseData.stages[state.stageIndex];
        if (!stage) return state;
        const statements = getActiveStatements(stage, state);
        return { ...state, statementIndex: prevIndex(state.statementIndex, statements.length) };
      }

      case 'PRESS': {
        if (state.phase !== 'cross_examination') return state;
        const stage = this.caseData.stages[state.stageIndex];
        if (!stage) return state;
        const statements = getActiveStatements(stage, state);
        const statement = statements[state.statementIndex];
        if (!statement?.press) return state;
        if (state.pressedStatementIds.includes(statement.id)) return state;
        return {
          ...state,
          phase: 'press_sequence',
          dialogueIndex: 0,
          activePressStatementId: statement.id,
        };
      }

      case 'OPEN_COURT_RECORD': {
        if (state.phase === 'evidence_menu') return state;
        if (['title', 'summary', 'game_over'].includes(state.phase)) return state;
        const firstEvidence = this.caseData.evidence.find((evidence) =>
          state.acquiredEvidenceIds.includes(evidence.id),
        );
        return {
          ...state,
          phase: 'evidence_menu',
          selectedEvidenceId: firstEvidence?.id ?? null,
          courtRecordReturnPhase: state.phase,
          courtRecordReturnDialogueIndex: state.dialogueIndex,
          courtRecordReturnStatementIndex: state.statementIndex,
          courtRecordCanPresent: state.phase === 'cross_examination',
        };
      }

      case 'CLOSE_COURT_RECORD': {
        if (state.phase !== 'evidence_menu') return state;
        const returnPhase = state.courtRecordReturnPhase ?? 'cross_examination';
        return {
          ...state,
          phase: returnPhase,
          dialogueIndex: state.courtRecordReturnDialogueIndex ?? 0,
          statementIndex: state.courtRecordReturnStatementIndex ?? 0,
          selectedEvidenceId: null,
          activePressStatementId: null,
          courtRecordReturnPhase: null,
          courtRecordReturnDialogueIndex: 0,
          courtRecordReturnStatementIndex: 0,
          courtRecordCanPresent: false,
        };
      }

      case 'SELECT_EVIDENCE': {
        if (state.phase !== 'evidence_menu') return state;
        if (!state.acquiredEvidenceIds.includes(event.evidenceId)) return state;
        const exists = this.caseData.evidence.some((evidence) => evidence.id === event.evidenceId);
        if (!exists) return state;
        return { ...state, selectedEvidenceId: event.evidenceId };
      }

      case 'PRESENT': {
        if (state.phase !== 'evidence_menu') return state;
        if (!state.courtRecordCanPresent) return state;
        return resolvePresent(this.caseData, state);
      }

      case 'RETRY_STAGE': {
        if (state.phase !== 'game_over') return state;
        return retryCurrentStage(this.caseData, state);
      }

      case 'RESTART': {
        if (state.phase !== 'summary' && state.phase !== 'game_over') return state;
        return this.createInitialState();
      }

      default:
        return state;
    }
  }

  snapshot(state: RuntimeState): GameSnapshot {
    const stage = this.caseData.stages[state.stageIndex] ?? null;
    const activeStatements = stage ? getActiveStatements(stage, state) : [];
    const statementIndex = wrapIndex(state.statementIndex, activeStatements.length);
    const currentStatement = activeStatements[statementIndex] ?? null;
    const dialogueSequence = dialogueSequenceForPhase(this.caseData, state);
    const currentLine = currentLineForPhase(this.caseData, state);
    const availableEvidence = this.caseData.evidence.filter((evidence) =>
      state.acquiredEvidenceIds.includes(evidence.id),
    );
    const selectedEvidence = this.caseData.evidence.find((e) => e.id === state.selectedEvidenceId) ?? null;
    const canPress = state.phase === 'cross_examination' && currentStatement?.press != null && !state.pressedStatementIds.includes(currentStatement.id);
    const canPresent = state.phase === 'evidence_menu' && state.courtRecordCanPresent === true && Boolean(state.selectedEvidenceId);
    const stageProgress = this.caseData.stages.length === 0 ? 1 : (state.stageIndex + 1) / this.caseData.stages.length;

    return {
      caseData: this.caseData,
      state: { ...state, statementIndex },
      currentStage: stage,
      activeStatements,
      currentStatement,
      dialogueSequence,
      dialogueSequenceKind: dialogueKindForPhase(state),
      currentLine,
      availableEvidence,
      selectedEvidence,
      canPress,
      canPresent,
      stageProgress,
      titleScreen: this.caseData.opening.titleScreen,
    };
  }

  restore(data: unknown): RuntimeState | null {
    // Runtime 只接受经过结构校验的存档；任何失败都返回 null。
    if (!data || typeof data !== 'object') return null;
    const candidate = data as Record<string, unknown>;
    if (candidate.version !== 'paper-court-save-v1') return null;
    if (candidate.caseId !== this.caseData.metadata.id) return null;
    if (typeof candidate.state !== 'string' || !RUNTIME_PHASES.includes(candidate.state as never)) return null;

    const credibility = this.caseData.rules?.credibility ?? 5;
    const stageIndex = Math.max(0, Math.min(this.caseData.stages.length - 1, Number(candidate.stageIndex) || 0));
    const stage = this.caseData.stages[stageIndex] ?? null;
    const appendedStatementIds = Array.isArray(candidate.appendedStatementIds)
      ? candidate.appendedStatementIds.filter((x): x is string => typeof x === 'string')
      : [];
    const replacedStatementIds = Array.isArray(candidate.replacedStatementIds)
      ? candidate.replacedStatementIds.filter((x): x is string => typeof x === 'string')
      : [];
    const statements = stage
      ? getActiveStatements(stage, { ...this.createInitialState(), appendedStatementIds, replacedStatementIds })
      : [];
    const savedStatementIndex = Math.max(0, Number(candidate.statementIndex) || 0);

    return {
      ...this.createInitialState(),
      phase: candidate.state as RuntimeState['phase'],
      stageIndex,
      dialogueIndex: Math.max(0, Number(candidate.dialogueIndex) || 0),
      statementIndex: Math.min(savedStatementIndex, Math.max(0, statements.length - 1)),
      acquiredEvidenceIds: Array.isArray(candidate.acquiredEvidenceIds) ? candidate.acquiredEvidenceIds.filter((x): x is string => typeof x === 'string') : [],
      credibility: Math.max(0, Math.min(credibility, Number(candidate.credibility) || credibility)),
      pressedStatementIds: Array.isArray(candidate.pressedStatementIds) ? candidate.pressedStatementIds.filter((x): x is string => typeof x === 'string') : [],
      appendedStatementIds,
      replacedStatementIds,
      completedStageIds: Array.isArray(candidate.completedStageIds) ? candidate.completedStageIds.filter((x): x is string => typeof x === 'string') : [],
      gameOver: candidate.state === 'game_over',
      complete: candidate.state === 'summary',
      courtRecordReturnPhase:
        typeof candidate.courtRecordReturnPhase === 'string' &&
        RUNTIME_PHASES.includes(candidate.courtRecordReturnPhase as never)
          ? (candidate.courtRecordReturnPhase as RuntimeState['phase'])
          : null,
      courtRecordReturnDialogueIndex: Number(candidate.courtRecordReturnDialogueIndex) || 0,
      courtRecordReturnStatementIndex: Number(candidate.courtRecordReturnStatementIndex) || 0,
      courtRecordCanPresent: candidate.courtRecordCanPresent === true,
    };
  }
}

export { getActiveStatements, hasContradiction, isCorrectPresent };

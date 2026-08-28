import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGameCase } from '@paper-court/case-schema';
import { TrialEngine } from '../engine.js';
import { getActiveStatements } from '../testimony.js';
import type { RuntimeState } from '../types.js';

const here = dirname(fileURLToPath(import.meta.url));
const demoPath = resolve(here, '../../../../data/cases/demo/case.json');
const caseData = parseGameCase(JSON.parse(readFileSync(demoPath, 'utf8')));
const engine = new TrialEngine(caseData);

function advanceSequence(engine: TrialEngine, state: RuntimeState, maxSteps = 400): RuntimeState {
  let current = state;
  for (let i = 0; i < maxSteps; i += 1) {
    const snapshot = engine.snapshot(current);
    if (snapshot.dialogueSequence === null && !['testimony_intro'].includes(current.phase)) break;
    if (current.phase === 'title') current = engine.transition(current, { type: 'START' });
    else current = engine.transition(current, { type: 'ADVANCE' });
  }
  return current;
}

function stateForStage(stageIndex: number, phase: RuntimeState['phase'] = 'cross_examination'): RuntimeState {
  return {
    caseId: 'demo',
    phase,
    stageIndex,
    dialogueIndex: 0,
    statementIndex: 0,
    selectedEvidenceId: null,
    activePressStatementId: null,
    acquiredEvidenceIds: caseData.evidence.map((e) => e.id),
    credibility: 5,
    maxCredibility: 5,
    pressedStatementIds: [],
    appendedStatementIds: [],
    replacedStatementIds: [],
    completedStageIds: [],
    gameOver: false,
    complete: false,
  };
}

describe('statement navigation', () => {
  it('wraps from last statement to first and from first to last', () => {
    const state = stateForStage(0);
    const stage = caseData.stages[0]!;
    const statements = getActiveStatements(stage, state);
    const lastIndex = statements.length - 1;

    let current = engine.transition({ ...state, statementIndex: lastIndex }, { type: 'NEXT_STATEMENT' });
    expect(engine.snapshot(current).state.statementIndex).toBe(0);

    current = engine.transition({ ...state, statementIndex: 0 }, { type: 'PREV_STATEMENT' });
    expect(engine.snapshot(current).state.statementIndex).toBe(lastIndex);
  });

  it('does not mutate state on invalid navigation phase', () => {
    const state = stateForStage(0, 'narrative');
    expect(engine.transition(state, { type: 'NEXT_STATEMENT' })).toEqual(state);
  });
});

describe('press -> append_statement', () => {
  it('appends a real statement and includes it in left/right navigation', () => {
    const pressStageIndex = caseData.stages.findIndex((stage) =>
      stage.testimony.statements.some(
        (s) => s.press?.effect.type === 'append_statement' && s.press.effect.statement.contradiction,
      ),
    );
    expect(pressStageIndex).toBeGreaterThanOrEqual(0);

    const stage = caseData.stages[pressStageIndex]!;
    let state = stateForStage(pressStageIndex);
    const before = getActiveStatements(stage, state);
    expect(before).toHaveLength(3);

    const pressStatement = stage.testimony.statements.find((s) => s.press?.effect.type === 'append_statement')!;
    const pressIndex = before.findIndex((s) => s.id === pressStatement.id);
    state = engine.transition({ ...state, statementIndex: pressIndex }, { type: 'PRESS' });
    expect(state.phase).toBe('press_sequence');

    state = advanceSequence(engine, state, 40);
    expect(state.phase).toBe('cross_examination');
    expect(state.appendedStatementIds).toContain(
      pressStatement.press!.effect.type === 'append_statement' ? pressStatement.press!.effect.statement.id : 'never',
    );

    const after = getActiveStatements(stage, state);
    expect(after).toHaveLength(4);
    const appendedIndex = state.statementIndex;
    expect(after[appendedIndex]!.contradiction).toBeTruthy();

    const next = engine.transition(state, { type: 'NEXT_STATEMENT' });
    expect(engine.snapshot(next).state.statementIndex).toBe((appendedIndex + 1) % after.length);
    const prev = engine.transition({ ...state, statementIndex: appendedIndex }, { type: 'PREV_STATEMENT' });
    expect(engine.snapshot(prev).state.statementIndex).toBe((appendedIndex - 1 + after.length) % after.length);
  });
});

describe('present evidence', () => {
  it('correct statement + correct evidence = SUCCESS sequence', () => {
    const stage = caseData.stages[0]!;
    const target = stage.testimony.statements.find((s) => s.contradiction)!;
    const statementIndex = stage.testimony.statements.findIndex((s) => s.id === target.id);
    const correctEvidenceId = target.contradiction!.acceptedEvidenceIds[0]!;

    let state = stateForStage(0, 'cross_examination');
    state = { ...state, statementIndex };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId: correctEvidenceId });
    state = engine.transition(state, { type: 'PRESENT' });
    expect(state.phase).toBe('correct_present');
  });

  it('wrong evidence costs exactly one credibility point', () => {
    const stage = caseData.stages[0]!;
    const target = stage.testimony.statements.find((s) => s.contradiction)!;
    const statementIndex = stage.testimony.statements.findIndex((s) => s.id === target.id);
    const wrongEvidenceId = caseData.evidence.find((e) => !target.contradiction!.acceptedEvidenceIds.includes(e.id))!.id;

    let state = stateForStage(0, 'cross_examination');
    state = { ...state, statementIndex };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId: wrongEvidenceId });
    state = engine.transition(state, { type: 'PRESENT' });
    expect(state.phase).toBe('wrong_present');
    expect(state.credibility).toBe(4);
  });
});

describe('stage progression', () => {
  it('advances to the next stage after resolution dialogue finishes', () => {
    const stage = caseData.stages[0]!;
    const target = stage.testimony.statements.find((s) => s.contradiction)!;
    const statementIndex = stage.testimony.statements.findIndex((s) => s.id === target.id);
    const correctEvidenceId = target.contradiction!.acceptedEvidenceIds[0]!;

    let state = stateForStage(0, 'cross_examination');
    state = { ...state, statementIndex };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId: correctEvidenceId });
    state = engine.transition(state, { type: 'PRESENT' });
    const resolutionLength =
      stage.resolution.defenseExplanation.length +
      stage.resolution.prosecutorReaction.length +
      (stage.resolution.judgeReaction?.length ?? 0);
    for (let i = 0; i < resolutionLength; i += 1) {
      state = engine.transition(state, { type: 'ADVANCE' });
    }
    expect(state.stageIndex).toBe(1);
    expect(state.phase).toBe('narrative');
  });
});

describe('game over and retry', () => {
  it('reaches game_over at zero credibility and retries from current testimony', () => {
    let state = stateForStage(0, 'cross_examination');
    state = { ...state, credibility: 1 };
    const stage = caseData.stages[0]!;
    const target = stage.testimony.statements.find((s) => s.contradiction)!;
    const statementIndex = stage.testimony.statements.findIndex((s) => s.id === target.id);
    const wrongEvidenceId = caseData.evidence.find((e) => !target.contradiction!.acceptedEvidenceIds.includes(e.id))!.id;
    state = { ...state, statementIndex };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId: wrongEvidenceId });
    state = engine.transition(state, { type: 'PRESENT' });
    state = advanceSequence(engine, state, 20);
    expect(state.phase).toBe('game_over');
    expect(state.gameOver).toBe(true);

    state = engine.transition(state, { type: 'RETRY_STAGE' });
    expect(state.phase).toBe('testimony_intro');
    expect(state.credibility).toBe(5);
  });
});

describe('no runtime network', () => {
  it('engine never calls fetch or any LLM transport', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error('game engine attempted a network call');
    }) as typeof fetch;

    try {
      let state = engine.createInitialState();
      state = engine.transition(state, { type: 'START' });
      state = advanceSequence(engine, state, 500);
      expect(state.phase).not.toBe('title');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('save / restore', () => {
  it('restores a saved runtime state', () => {
    const restored = engine.restore({
      version: 'paper-court-save-v1',
      caseId: 'demo',
      stageId: 'stage_rq',
      state: 'cross_examination',
      stageIndex: 0,
      dialogueIndex: 0,
      statementIndex: 1,
      acquiredEvidenceIds: ['EV_RQ'],
      credibility: 4,
      pressedStatementIds: [],
      appendedStatementIds: [],
      replacedStatementIds: [],
      completedStageIds: [],
    });
    expect(restored?.phase).toBe('cross_examination');
    expect(restored?.statementIndex).toBe(1);
    expect(restored?.credibility).toBe(4);
  });
});

describe('court record across phases', () => {
  it('can open court record during narrative in view-only mode and return to narrative', () => {
    let state = stateForStage(0, 'narrative');
    state = { ...state, dialogueIndex: 3 };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    expect(state.phase).toBe('evidence_menu');
    expect(state.selectedEvidenceId).toBeTruthy();
    const snapshot = engine.snapshot(state);
    expect(snapshot.canPresent).toBe(false);

    // 选择证物是允许的，但不能指证
    const evidenceId = caseData.evidence.find((e) => state.acquiredEvidenceIds.includes(e.id))!.id;
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId });
    state = engine.transition(state, { type: 'PRESENT' });
    expect(state.phase).toBe('evidence_menu');

    state = engine.transition(state, { type: 'CLOSE_COURT_RECORD' });
    expect(state.phase).toBe('narrative');
    expect(state.dialogueIndex).toBe(3);
  });

  it('can present only when opened from cross-examination', () => {
    const stage = caseData.stages[0]!;
    const target = stage.testimony.statements.find((s) => s.contradiction)!;
    let state = stateForStage(0, 'cross_examination');
    state = { ...state, statementIndex: stage.testimony.statements.indexOf(target) };
    state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
    const good = target.contradiction!.acceptedEvidenceIds[0]!;
    state = engine.transition(state, { type: 'SELECT_EVIDENCE', evidenceId: good });
    const snapshot = engine.snapshot(state);
    expect(snapshot.canPresent).toBe(true);

    state = engine.transition(state, { type: 'PRESENT' });
    expect(state.phase).toBe('correct_present');
  });
});

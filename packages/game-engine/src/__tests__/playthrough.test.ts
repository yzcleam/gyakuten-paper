import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGameCase } from '@paper-court/case-schema';
import { TrialEngine } from '../engine.js';
import type { RuntimeState } from '../types.js';

const here = dirname(fileURLToPath(import.meta.url));
const demoPath = resolve(here, '../../../../data/cases/demo/case.json');
const caseData = parseGameCase(JSON.parse(readFileSync(demoPath, 'utf8')));

function phase(engine: TrialEngine, state: RuntimeState): string {
  return engine.snapshot(state).state.phase;
}

function advance(engine: TrialEngine, state: RuntimeState, times = 1): RuntimeState {
  let current = state;
  for (let i = 0; i < times; i += 1) current = engine.transition(current, { type: 'ADVANCE' });
  return current;
}

describe('full demo playthrough', () => {
  it('goes from title to paper summary using correct answers and the press puzzle', () => {
    const engine = new TrialEngine(caseData);
    let state = engine.createInitialState();
    state = engine.transition(state, { type: 'START' });

    while (phase(engine, state) === 'case_intro') state = advance(engine, state);

    for (let stageIndex = 0; stageIndex < caseData.stages.length; stageIndex += 1) {
      while (phase(engine, state) === 'narrative') state = advance(engine, state);
      while (phase(engine, state) === 'testimony_intro') state = advance(engine, state);

      if (stageIndex === caseData.stages.length - 1) {
        const snapshot = engine.snapshot(state);
        const pressStatement = snapshot.activeStatements.find((s) => s.press);
        expect(pressStatement).toBeTruthy();
        state = { ...state, statementIndex: snapshot.activeStatements.indexOf(pressStatement!) };
        state = engine.transition(state, { type: 'PRESS' });
        while (phase(engine, state) === 'press_sequence') state = advance(engine, state);
        expect(engine.snapshot(state).activeStatements.length).toBe(4);
      }

      const snapshot = engine.snapshot(state);
      const target = snapshot.activeStatements.find((s) => s.contradiction);
      expect(target).toBeTruthy();
      state = { ...state, statementIndex: snapshot.activeStatements.indexOf(target!) };
      state = engine.transition(state, { type: 'OPEN_COURT_RECORD' });
      state = engine.transition(state, {
        type: 'SELECT_EVIDENCE',
        evidenceId: target!.contradiction!.acceptedEvidenceIds[0]!,
      });
      state = engine.transition(state, { type: 'PRESENT' });
      expect(phase(engine, state)).toBe('correct_present');

      while (phase(engine, state) === 'correct_present') state = advance(engine, state);
    }

    while (phase(engine, state) === 'ending') state = advance(engine, state);
    expect(phase(engine, state)).toBe('summary');
    expect(state.complete).toBe(true);
    expect(state.credibility).toBe(5);
  });
});

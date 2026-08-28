import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseGameCase } from '../index.js';
import { evaluateCaseReadiness, scoreCaseQuality, validateCaseStructure } from '../validators.js';

const here = dirname(fileURLToPath(import.meta.url));
const demoPath = resolve(here, '../../../../data/cases/demo/case.json');

describe('demo case schema', () => {
  const raw = JSON.parse(readFileSync(demoPath, 'utf8'));
  const parsed = parseGameCase(raw);

  it('parses demo-case.json', () => {
    expect(parsed.metadata.id).toBe('demo');
    expect(parsed.stages.length).toBeGreaterThanOrEqual(4);
  });

  it('passes all structural validators', () => {
    const { report } = validateCaseStructure(raw);
    const errors = report.issues.filter((issue) => issue.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('has a press append puzzle', () => {
    const pressPuzzles = parsed.stages.filter((stage) =>
      stage.testimony.statements.some(
        (s) => s.press?.effect.type === 'append_statement' && s.press.effect.statement.contradiction,
      ),
    );
    expect(pressPuzzles.length).toBeGreaterThanOrEqual(1);
  });

  it('has at least 8 evidence items and formula evidence', () => {
    expect(parsed.evidence.length).toBeGreaterThanOrEqual(8);
    expect(parsed.evidence.some((e) => e.asset?.type === 'formula')).toBe(true);
  });

  it('produces a case quality score', () => {
    const score = scoreCaseQuality(parsed);
    expect(score.puzzleCoverage).toBe(1);
    expect(score.sourceFaithfulness).toBe(1);
  });

  it('evaluates demo case as READY', () => {
    const result = evaluateCaseReadiness(raw);
    expect(result.evaluation?.status).toBe('READY');
  });
});

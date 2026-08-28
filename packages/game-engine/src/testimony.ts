import type { TestimonyStatement, TrialStage } from '@paper-court/case-schema';
import type { RuntimeState } from './types.js';

function uniqueById(statements: TestimonyStatement[]): TestimonyStatement[] {
  const seen = new Set<string>();
  return statements.filter((statement) => {
    if (seen.has(statement.id)) return false;
    seen.add(statement.id);
    return true;
  });
}

function getReplacements(stage: TrialStage, state: RuntimeState): Map<string, TestimonyStatement> {
  const replacements = new Map<string, TestimonyStatement>();
  for (const statement of stage.testimony.statements) {
    const effect = statement.press?.effect;
    if (effect?.type === 'replace_statement' && state.replacedStatementIds.includes(effect.targetStatementId)) {
      replacements.set(effect.targetStatementId, effect.statement);
    }
  }
  return replacements;
}

function getAppended(stage: TrialStage, state: RuntimeState): TestimonyStatement[] {
  const appended: TestimonyStatement[] = [];
  for (const statement of stage.testimony.statements) {
    const effect = statement.press?.effect;
    if (effect?.type === 'append_statement' && state.appendedStatementIds.includes(effect.statement.id)) {
      appended.push(effect.statement);
    }
  }
  return appended;
}

/**
 * 证言循环列表。追加证言（press -> append_statement）会成为真正的 Statement，
 * 并按照 order 字段进入左右循环；替换证言同理。
 */
export function getActiveStatements(stage: TrialStage, state: RuntimeState): TestimonyStatement[] {
  const replacements = getReplacements(stage, state);
  const base = stage.testimony.statements.map((statement) => replacements.get(statement.id) ?? statement);
  const appended = getAppended(stage, state);
  return uniqueById([...base, ...appended]).sort((a, b) => a.order - b.order);
}

export function findStatementIndex(statements: TestimonyStatement[], statementId: string | null): number {
  if (!statementId) return 0;
  const index = statements.findIndex((statement) => statement.id === statementId);
  return index < 0 ? 0 : index;
}

export function hasContradiction(statement: TestimonyStatement | null): boolean {
  return Boolean(statement?.contradiction && statement.contradiction.acceptedEvidenceIds.length > 0);
}

export function isCorrectPresent(
  statement: TestimonyStatement | null,
  evidenceId: string | null,
): boolean {
  if (!statement?.contradiction || !evidenceId) return false;
  return statement.contradiction.acceptedEvidenceIds.includes(evidenceId);
}

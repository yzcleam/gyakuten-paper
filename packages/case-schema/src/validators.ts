import type { Evidence, GameCase, TrialStage } from './index.js';
import { GameCaseSchema } from './index.js';

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  code: string;
  severity: ValidationSeverity;
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  issues: ValidationIssue[];
}

function stageIndex(caseData: GameCase, stageId: string): number {
  return caseData.stages.findIndex((stage) => stage.id === stageId);
}

function stageEvidenceUnlocks(stage: TrialStage): string[] {
  return stage.narrative
    .map((line) => line.evidenceUnlock)
    .filter((id): id is string => Boolean(id));
}

/** 基础证言 + press 可能追加/替换的证言，二者都属于可指证循环。 */
function allReachableStatements(stage: TrialStage) {
  const statements = [...stage.testimony.statements];
  for (const statement of stage.testimony.statements) {
    const effect = statement.press?.effect;
    if (effect?.type === 'append_statement') statements.push(effect.statement);
    if (effect?.type === 'replace_statement') statements.push(effect.statement);
  }
  return statements;
}

export function evidenceSourceValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const knownBlocks = new Set(Object.keys(caseData.sourceIndex));
  for (const evidence of caseData.evidence) {
    if (evidence.sourceBlockIds.length === 0) {
      issues.push({ code: 'EVIDENCE_NO_SOURCE', severity: 'error', message: `Evidence ${evidence.id} has no source blocks.` });
    }
    for (const blockId of evidence.sourceBlockIds) {
      if (!knownBlocks.has(blockId)) {
        issues.push({ code: 'EVIDENCE_UNKNOWN_SOURCE', severity: 'error', message: `Evidence ${evidence.id} references missing source block ${blockId}.` });
      }
    }
    for (const page of evidence.sourcePages) {
      if (!Number.isInteger(page) || page < 1) {
        issues.push({ code: 'EVIDENCE_BAD_PAGE', severity: 'error', message: `Evidence ${evidence.id} has invalid page ${page}.` });
      }
    }
  }
  return issues;
}

export function contradictionValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const evidenceIds = new Set(caseData.evidence.map((e) => e.id));

  for (const stage of caseData.stages) {
    const reachable = allReachableStatements(stage);
    const targetCount = reachable.filter((s) => s.contradiction).length;
    if (targetCount === 0) {
      issues.push({ code: 'STAGE_NO_CONTRADICTION', severity: 'error', message: `Stage ${stage.id} has no contradiction target.` });
      continue;
    }
    if (targetCount > 1) {
      issues.push({ code: 'STAGE_MULTIPLE_CONTRADICTIONS', severity: 'error', message: `Stage ${stage.id} has ${targetCount} contradiction targets; exactly one is allowed per testimony.` });
    }

    for (const statement of reachable) {
      const contradiction = statement.contradiction;
      if (!contradiction) continue;
      if (contradiction.evidenceId && !evidenceIds.has(contradiction.evidenceId)) {
        issues.push({ code: 'CONTRADICTION_UNKNOWN_EVIDENCE', severity: 'error', message: `${stage.id}/${statement.id} references missing evidence ${contradiction.evidenceId}.` });
      }
      if (contradiction.acceptedEvidenceIds.length === 0) {
        issues.push({ code: 'CONTRADICTION_NO_ANSWER', severity: 'error', message: `${stage.id}/${statement.id} has no accepted evidence.` });
      }
      for (const evidenceId of contradiction.acceptedEvidenceIds) {
        if (!evidenceIds.has(evidenceId)) {
          issues.push({ code: 'CONTRADICTION_UNKNOWN_ACCEPTED', severity: 'error', message: `${stage.id}/${statement.id} accepts missing evidence ${evidenceId}.` });
        }
      }
    }
  }
  return issues;
}

export function evidenceAvailabilityValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const stage of caseData.stages) {
    const stageIdx = stageIndex(caseData, stage.id);
    for (const statement of allReachableStatements(stage)) {
      for (const evidenceId of statement.contradiction?.acceptedEvidenceIds ?? []) {
        const evidence = caseData.evidence.find((e) => e.id === evidenceId);
        if (!evidence) continue;
        const acquiredStageIdx = stageIndex(caseData, evidence.acquiredAtStage);
        if (acquiredStageIdx === -1) {
          if (evidence.acquiredAtStage !== 'opening') {
            issues.push({ code: 'EVIDENCE_UNKNOWN_ACQUIRE_STAGE', severity: 'error', message: `Evidence ${evidenceId} acquiredAtStage=${evidence.acquiredAtStage} is not a stage.` });
          }
          continue;
        }
        if (acquiredStageIdx > stageIdx) {
          issues.push({ code: 'EVIDENCE_NOT_YET_AVAILABLE', severity: 'error', message: `${stage.id}/${statement.id} requires ${evidenceId} acquired at stage ${evidence.acquiredAtStage} (after current stage).` });
        }
        if (acquiredStageIdx === stageIdx && !stageEvidenceUnlocks(stage).includes(evidenceId)) {
          issues.push({ code: 'EVIDENCE_UNLOCK_MISSING', severity: 'warning', message: `${stage.id} requires ${evidenceId} but narrative has no evidenceUnlock for it.` });
        }
      }
    }
  }
  return issues;
}

export function pressReachabilityValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const stage of caseData.stages) {
    const appendTargets = new Set<string>();
    const replaceTargets = new Map<string, string>();
    const statementIds = new Set(stage.testimony.statements.map((s) => s.id));

    for (const statement of stage.testimony.statements) {
      const effect = statement.press?.effect;
      if (!effect) continue;
      if (effect.type === 'append_statement') {
        appendTargets.add(effect.statement.id);
        if (!statementIds.has(effect.insertAfter)) {
          issues.push({ code: 'PRESS_BAD_INSERT_AFTER', severity: 'error', message: `${stage.id}/${statement.id} insertAfter references missing statement ${effect.insertAfter}.` });
        }
      }
      if (effect.type === 'replace_statement') {
        replaceTargets.set(effect.targetStatementId, effect.statement.id);
        if (!statementIds.has(effect.targetStatementId)) {
          issues.push({ code: 'PRESS_BAD_REPLACE_TARGET', severity: 'error', message: `${stage.id}/${statement.id} replace target ${effect.targetStatementId} missing.` });
        }
      }
    }

    for (const statement of stage.testimony.statements) {
      if (!statement.contradiction) continue;
      if (appendTargets.has(statement.id)) continue;
      if (replaceTargets.has(statement.id)) continue;
    }

    for (const id of appendTargets) {
      const statement = stage.testimony.statements
        .flatMap((s) => (s.press?.effect.type === 'append_statement' ? [s.press.effect.statement] : []))
        .find((s) => s.id === id);
      if (statement?.contradiction) continue;
      issues.push({ code: 'PRESS_APPEND_NO_CONTRADICTION', severity: 'warning', message: `${stage.id} append statement ${id} has no contradiction target.` });
    }
  }
  return issues;
}

export function stageReachabilityValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (let i = 0; i < caseData.stages.length; i += 1) {
    const stage = caseData.stages[i]!;
    const isLast = i === caseData.stages.length - 1;
    const next = stage.resolution.nextStageId;
    if (isLast && next) {
      issues.push({ code: 'LAST_STAGE_HAS_NEXT', severity: 'warning', message: `Final stage ${stage.id} declares nextStageId=${next}.` });
    }
    if (!isLast && next !== caseData.stages[i + 1]!.id) {
      issues.push({ code: 'STAGE_CHAIN_BROKEN', severity: 'error', message: `Stage ${stage.id} should point to ${caseData.stages[i + 1]!.id}, got ${next ?? 'none'}.` });
    }
  }
  return issues;
}

export function sourceFaithfulnessValidator(caseData: GameCase): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const known = new Set(Object.keys(caseData.sourceIndex));
  const sourceIdsInCase = new Set<string>();
  for (const evidence of caseData.evidence) {
    for (const id of evidence.sourceBlockIds) sourceIdsInCase.add(id);
  }
  for (const stage of caseData.stages) {
    for (const statement of stage.testimony.statements) {
      for (const id of statement.contradiction?.acceptedEvidenceIds ?? []) {
        const evidence = caseData.evidence.find((e) => e.id === id);
        for (const sourceBlockId of evidence?.sourceBlockIds ?? []) {
          if (!known.has(sourceBlockId)) {
            issues.push({ code: 'ANSWER_SOURCE_MISSING', severity: 'error', message: `${stage.id}/${statement.id} answer evidence ${id} references missing source ${sourceBlockId}.` });
          }
        }
      }
    }
  }
  return issues;
}

export function validateCaseStructure(input: unknown): { caseData: GameCase | null; report: ValidationReport } {
  const parsed = GameCaseSchema.safeParse(input);
  if (!parsed.success) {
    return {
      caseData: null,
      report: {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          code: 'SCHEMA_INVALID',
          severity: 'error' as const,
          message: `${issue.path.join('.')}: ${issue.message}`,
        })),
      },
    };
  }

  const issues = [
    ...evidenceSourceValidator(parsed.data),
    ...contradictionValidator(parsed.data),
    ...evidenceAvailabilityValidator(parsed.data),
    ...pressReachabilityValidator(parsed.data),
    ...stageReachabilityValidator(parsed.data),
    ...sourceFaithfulnessValidator(parsed.data),
  ];
  return { caseData: parsed.data, report: { ok: issues.every((i) => i.severity !== 'error'), issues } };
}

export interface CaseQualityScore {
  sourceFaithfulness: number;
  evidenceCoverage: number;
  puzzleCoverage: number;
  stageReachability: number;
  pressPuzzleCount: number;
}

export function scoreCaseQuality(caseData: GameCase): CaseQualityScore {
  const evidenceWithSource = caseData.evidence.filter((e) =>
    e.sourceBlockIds.every((id) => Object.keys(caseData.sourceIndex).includes(id)),
  ).length;
  const contradictionStages = caseData.stages.filter((stage) =>
    allReachableStatements(stage).some((s) => s.contradiction),
  ).length;
  const pressPuzzles = caseData.stages.filter((stage) =>
    stage.testimony.statements.some(
      (s) =>
        s.press?.effect.type === 'append_statement' &&
        s.press.effect.statement.contradiction,
    ),
  ).length;

  return {
    sourceFaithfulness: caseData.evidence.length === 0 ? 0 : evidenceWithSource / caseData.evidence.length,
    evidenceCoverage: Math.min(1, caseData.evidence.length / 8),
    puzzleCoverage: caseData.stages.length === 0 ? 0 : contradictionStages / caseData.stages.length,
    stageReachability: 1,
    pressPuzzleCount: pressPuzzles,
  };
}

export function sortEvidenceForRecord(evidence: Evidence[]): Evidence[] {
  return [...evidence].sort((a, b) => a.id.localeCompare(b.id));
}

export type CaseBuildStatus = 'READY' | 'BUILD_FAILED';

export interface CaseReadinessEvaluation {
  status: CaseBuildStatus;
  quality: CaseQualityScore;
  errorCount: number;
  warningCount: number;
  thresholds: {
    sourceFaithfulness: number;
    evidenceCoverage: number;
    puzzleCoverage: number;
    stageReachability: number;
    minPressPuzzles: number;
  };
}

/**
 * Phase 2 编译判定：所有结构错误必须为 0，且质量分达到阈值才允许 READY。
 */
export function evaluateCaseReadiness(
  input: unknown,
): { caseData: GameCase | null; report: ValidationReport; evaluation: CaseReadinessEvaluation | null } {
  const { caseData, report } = validateCaseStructure(input);
  if (!caseData) {
    return {
      caseData: null,
      report,
      evaluation: null,
    };
  }

  const quality = scoreCaseQuality(caseData);
  const errorCount = report.issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = report.issues.filter((issue) => issue.severity === 'warning').length;
  const thresholds = {
    sourceFaithfulness: 0.95,
    evidenceCoverage: 0.9,
    puzzleCoverage: 1,
    stageReachability: 1,
    minPressPuzzles: 1,
  };
  const passed =
    errorCount === 0 &&
    quality.sourceFaithfulness >= thresholds.sourceFaithfulness &&
    quality.evidenceCoverage >= thresholds.evidenceCoverage &&
    quality.puzzleCoverage >= thresholds.puzzleCoverage &&
    quality.stageReachability >= thresholds.stageReachability &&
    quality.pressPuzzleCount >= thresholds.minPressPuzzles;

  return {
    caseData,
    report,
    evaluation: {
      status: passed ? 'READY' : 'BUILD_FAILED',
      quality,
      errorCount,
      warningCount,
      thresholds,
    },
  };
}

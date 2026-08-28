import { z } from 'zod';
import { TrialStageSchema } from '@paper-court/case-schema';

export const PAPER_FACT_CATEGORIES = [
  'research_question',
  'definition',
  'assumption',
  'mechanism',
  'hypothesis',
  'method',
  'sample',
  'variable',
  'formula',
  'result',
  'figure_result',
  'robustness',
  'conclusion',
  'limitation',
] as const;

export const PaperFactSchema = z.object({
  id: z.string(),
  category: z.enum(PAPER_FACT_CATEGORIES),
  statement: z.string().min(1),
  importance: z.number().min(0).max(1),
  sourceBlockIds: z.array(z.string()).min(1),
  confidence: z.number().min(0).max(1),
});

export const FactsOutputSchema = z.object({
  facts: z.array(PaperFactSchema).min(1),
});

export const ClaimNodeSchema = z.object({
  id: z.string(),
  statement: z.string().min(1),
  type: z.string(),
  sourceFactIds: z.array(z.string()).min(1),
  supports: z.array(z.string()),
  dependsOn: z.array(z.string()),
  contradictableAspects: z.array(z.string()),
});

export const ClaimsOutputSchema = z.object({
  nodes: z.array(ClaimNodeSchema).min(1),
});

export const EVIDENCE_GENERATION_CATEGORIES = [
  'claim',
  'definition',
  'formula',
  'method',
  'sample',
  'result',
  'figure',
  'table',
  'conclusion',
] as const;

export const EvidenceGenerationSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.enum(EVIDENCE_GENERATION_CATEGORIES),
  shortDescription: z.string().min(1).max(80),
  detail: z.string(),
  sourceBlockIds: z.array(z.string()).min(1),
  sourcePages: z.array(z.number().positive()).min(1),
  asset: z
    .object({
      type: z.enum(['image', 'crop', 'formula', 'table']),
      path: z.string().optional(),
      latex: z.string().optional(),
    })
    .optional(),
  acquiredAtStage: z.string(),
});

export const EvidenceOutputSchema = z.object({
  evidence: z.array(EvidenceGenerationSchema).min(1),
});

export const CasePlanStageSchema = z.object({
  id: z.string(),
  learningGoal: z.string(),
  factsToTeach: z.array(z.string()).min(1),
  evidenceIntroduced: z.array(z.string()),
  contradictionType: z.string(),
  targetFact: z.string(),
  difficulty: z.number().min(1).max(6),
  requiresPress: z.boolean(),
});

export const CasePlanOutputSchema = z.object({
  stages: z.array(CasePlanStageSchema).min(3),
});

export const PuzzleSpecSchema = z.object({
  stageId: z.string(),
  statement: z.string(),
  /** 检方看似成立、实际错误的推理链；用于让矛盾在剧情里显得专业可信。 */
  misleadingReasoning: z.string().optional(),
  correctEvidenceId: z.string(),
  acceptedEvidenceIds: z.array(z.string()).min(1),
  logicalExplanation: z.string(),
  requiresPress: z.boolean(),
  pressStatementId: z.string().optional(),
});

export const PuzzlesOutputSchema = z.object({
  puzzles: z.array(PuzzleSpecSchema).min(1),
});

/** 生成阶段的剧情比运行时 schema 更严格：每庭必须用 30-50 句叙事对话展开。 */
export const GeneratedTrialStageSchema = TrialStageSchema.extend({
  narrative: TrialStageSchema.shape.narrative.min(30).max(50),
});

export const ScenesRepairPatchSchema = z.object({
  changes: z.array(z.object({
    stageId: z.string(),
    stage: GeneratedTrialStageSchema,
  })).min(1),
});

export const SceneLineSchema = z.object({
  speaker: z.string(),
  text: z.string().min(1),
  emotion: z.string().optional(),
  pose: z.string().optional(),
  camera: z.enum(['defense', 'prosecution', 'judge', 'witness', 'overview', 'evidence']).optional(),
  effect: z.union([z.string(), z.array(z.string())]).optional(),
  evidenceUnlock: z.string().optional(),
});

/** scenes.stage.write 每次只输出一个 Stage。 */
export const StageSceneOutputSchema = z.object({
  stage: GeneratedTrialStageSchema,
});

/** 合并后的完整 scenes 产物。 */
export const ScenesOutputSchema = z.object({
  stages: z.array(GeneratedTrialStageSchema).min(1),
});

export type PaperFact = z.infer<typeof PaperFactSchema>;
export type FactsOutput = z.infer<typeof FactsOutputSchema>;
export type ClaimNode = z.infer<typeof ClaimNodeSchema>;
export type ClaimsOutput = z.infer<typeof ClaimsOutputSchema>;
export type EvidenceGeneration = z.infer<typeof EvidenceGenerationSchema>;
export type EvidenceOutput = z.infer<typeof EvidenceOutputSchema>;
export type CasePlanStage = z.infer<typeof CasePlanStageSchema>;
export type CasePlanOutput = z.infer<typeof CasePlanOutputSchema>;
export type PuzzleSpec = z.infer<typeof PuzzleSpecSchema>;
export type PuzzlesOutput = z.infer<typeof PuzzlesOutputSchema>;
export type ScenesOutput = z.infer<typeof ScenesOutputSchema>;
export type StageSceneOutput = z.infer<typeof StageSceneOutputSchema>;
export type ScenesRepairPatchOutput = z.infer<typeof ScenesRepairPatchSchema>;
export type SceneLine = z.infer<typeof SceneLineSchema>;
export type SceneSpec = z.infer<typeof TrialStageSchema>;

import { z } from 'zod';

export const VISUAL_EVENT_TYPES = [
  'camera',
  'pose',
  'shake',
  'flash',
  'sound',
  'evidence',
  'transition',
] as const;

export const CAMERA_TARGETS = [
  'defense',
  'prosecution',
  'judge',
  'witness',
  'overview',
  'evidence',
] as const;

export const CHARACTER_ROLES = ['judge', 'defense', 'prosecutor', 'witness', 'researcher'] as const;
export const EVIDENCE_CATEGORIES = [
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
export const EVIDENCE_ASSET_TYPES = ['image', 'crop', 'formula', 'table'] as const;
export const PRESS_EFFECT_TYPES = ['none', 'append_statement', 'replace_statement', 'unlock_evidence'] as const;

export const VisualEventSchema = z.object({
  type: z.enum(VISUAL_EVENT_TYPES),
  payload: z.unknown().optional(),
});

export const DialogueLineSchema = z.object({
  id: z.string().optional(),
  speaker: z.string(),
  text: z.string().min(1),
  emotion: z.string().optional(),
  pose: z.string().optional(),
  camera: z.enum(CAMERA_TARGETS).optional(),
  sfx: z.string().optional(),
  effect: z.union([z.string(), z.array(z.string())]).optional(),
  evidenceUnlock: z.string().optional(),
  events: z.array(VisualEventSchema).optional(),
});

export const CharacterSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(CHARACTER_ROLES),
  side: z.enum(['left', 'right', 'center']),
  title: z.string().optional(),
  color: z.string().optional(),
  portrait: z.string().optional(),
  poses: z.array(z.string()).optional(),
});

export const EvidenceAssetSchema = z.object({
  type: z.enum(EVIDENCE_ASSET_TYPES),
  path: z.string().optional(),
  latex: z.string().optional(),
});

export const EvidenceSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.enum(EVIDENCE_CATEGORIES),
  shortDescription: z.string().min(1).max(80),
  detail: z.string(),
  quote: z.string().optional(),
  sourceBlockIds: z.array(z.string()).min(1),
  sourcePages: z.array(z.number().positive()).min(1),
  asset: EvidenceAssetSchema.optional(),
  acquiredAtStage: z.string(),
});

export const ContradictionSchema = z.object({
  evidenceId: z.string().optional(),
  acceptedEvidenceIds: z.array(z.string()).min(1),
  explanation: z.string(),
});

export interface Contradiction {
  evidenceId?: string;
  acceptedEvidenceIds: string[];
  explanation: string;
}

export type PressEffect =
  | { type: 'none' }
  | { type: 'append_statement'; statement: TestimonyStatement; insertAfter: string }
  | { type: 'replace_statement'; targetStatementId: string; statement: TestimonyStatement }
  | { type: 'unlock_evidence'; evidenceId: string };

export interface PressInteraction {
  dialogue: z.infer<typeof DialogueLineSchema>[];
  effect: PressEffect;
}

export interface TestimonyStatement {
  id: string;
  text: string;
  speaker: string;
  order: number;
  press?: PressInteraction;
  contradiction?: Contradiction;
}

export const PressEffectSchema: z.ZodType<PressEffect> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({
    type: z.literal('append_statement'),
    statement: z.lazy(() => TestimonyStatementSchema),
    insertAfter: z.string(),
  }),
  z.object({
    type: z.literal('replace_statement'),
    targetStatementId: z.string(),
    statement: z.lazy(() => TestimonyStatementSchema),
  }),
  z.object({ type: z.literal('unlock_evidence'), evidenceId: z.string() }),
]);

export const PressInteractionSchema: z.ZodType<PressInteraction> = z.object({
  dialogue: z.array(DialogueLineSchema).min(1),
  effect: PressEffectSchema,
});

export const TestimonyStatementSchema: z.ZodType<TestimonyStatement> = z.object({
  id: z.string(),
  text: z.string().min(1),
  speaker: z.string(),
  order: z.number(),
  press: PressInteractionSchema.optional(),
  contradiction: ContradictionSchema.optional(),
});

export const TestimonySchema = z.object({
  id: z.string(),
  title: z.string(),
  statements: z.array(TestimonyStatementSchema).min(3),
  loop: z.literal(true),
});

export const ContradictionResolutionSchema = z.object({
  defenseExplanation: z.array(DialogueLineSchema).min(1),
  prosecutorReaction: z.array(DialogueLineSchema).min(1),
  judgeReaction: z.array(DialogueLineSchema).optional(),
  nextStageId: z.string().optional(),
});

export const TrialStageSchema = z.object({
  id: z.string(),
  title: z.string(),
  learningGoal: z.string().optional(),
  narrative: z.array(DialogueLineSchema).min(1),
  testimony: TestimonySchema,
  resolution: ContradictionResolutionSchema,
});

export const OpeningSchema = z.object({
  titleScreen: z.object({
    caseNumber: z.string(),
    caseTitle: z.string(),
    trialDay: z.string(),
    courtName: z.string(),
  }),
  dialogue: z.array(DialogueLineSchema).min(1),
});

export const PaperSummarySchema = z.object({
  researchQuestion: z.string(),
  theoryMechanism: z.string(),
  method: z.string(),
  coreResults: z.string(),
  conclusion: z.string(),
});

export const EndingSchema = z.object({
  dialogue: z.array(DialogueLineSchema).min(1),
  summary: PaperSummarySchema,
});

export const SourceEntrySchema = z.object({
  blockId: z.string(),
  page: z.number().positive(),
  type: z.string(),
  excerpt: z.string().optional(),
});

export const DefaultEvidenceImageSetSchema = z.object({
  detail: z.string(),
  card: z.string(),
  thumbnail: z.string(),
});

export const DefaultEvidenceImageSchema = z.object({
  anchor: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .optional(),
  categoryMap: z.record(z.string(), z.string()).optional(),
  defaults: z.record(z.string(), DefaultEvidenceImageSetSchema),
});

export const AssetManifestSchema = z.object({
  portraits: z.record(z.string(), z.string()).optional(),
  backgrounds: z.record(z.string(), z.string()).optional(),
  sfx: z.record(z.string(), z.string()).optional(),
  defaultEvidenceImage: DefaultEvidenceImageSchema.optional(),
});

export const WrongPresentRuleSchema = z.object({
  penalty: z.number().int().positive().default(1),
  dialogue: z.array(DialogueLineSchema).min(1),
});

export const GameCaseSchema = z.object({
  schemaVersion: z.string(),
  metadata: z.object({
    id: z.string(),
    title: z.string(),
    paperTitle: z.string(),
  }),
  characters: z.array(CharacterSchema).min(1),
  evidence: z.array(EvidenceSchema).min(1),
  stages: z.array(TrialStageSchema).min(1),
  opening: OpeningSchema,
  ending: EndingSchema,
  sourceIndex: z.record(z.string(), SourceEntrySchema),
  assets: AssetManifestSchema.optional(),
  rules: z
    .object({
      credibility: z.number().int().positive().default(5),
    })
    .optional(),
  wrongPresent: WrongPresentRuleSchema,
  gameOver: z.object({
    dialogue: z.array(DialogueLineSchema).min(1),
  }),
});

export type VisualEvent = z.infer<typeof VisualEventSchema>;
export type CameraTarget = (typeof CAMERA_TARGETS)[number];
export type CharacterRole = (typeof CHARACTER_ROLES)[number];
export type EvidenceCategory = (typeof EVIDENCE_CATEGORIES)[number];
export type DialogueLine = z.infer<typeof DialogueLineSchema>;
export type Character = z.infer<typeof CharacterSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type Testimony = z.infer<typeof TestimonySchema>;
export type ContradictionResolution = z.infer<typeof ContradictionResolutionSchema>;
export type TrialStage = z.infer<typeof TrialStageSchema>;
export type Opening = z.infer<typeof OpeningSchema>;
export type PaperSummary = z.infer<typeof PaperSummarySchema>;
export type Ending = z.infer<typeof EndingSchema>;
export type SourceEntry = z.infer<typeof SourceEntrySchema>;
export type DefaultEvidenceImageSet = z.infer<typeof DefaultEvidenceImageSetSchema>;
export type DefaultEvidenceImage = z.infer<typeof DefaultEvidenceImageSchema>;
export type AssetManifest = z.infer<typeof AssetManifestSchema>;
export type GameCase = z.infer<typeof GameCaseSchema>;

export function parseGameCase(json: unknown): GameCase {
  return GameCaseSchema.parse(json);
}

export * from './validators.js';

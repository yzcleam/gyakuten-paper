import { z } from 'zod';

export const PAPER_BLOCK_TYPES = [
  'title',
  'heading',
  'paragraph',
  'equation',
  'image',
  'table',
  'chart',
  'list',
] as const;

export const PaperBlockSchema = z.object({
  id: z.string(),
  type: z.enum(PAPER_BLOCK_TYPES),
  page: z.number().positive(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  content: z.string().optional(),
  latex: z.string().optional(),
  assetPath: z.string().optional(),
  caption: z.string().optional(),
  sectionPath: z.array(z.string()),
  previousBlockId: z.string().optional(),
  nextBlockId: z.string().optional(),
});

export const PaperSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  level: z.number().int().min(1).max(6),
  startBlockId: z.string().optional(),
  endBlockId: z.string().optional(),
});

export const PaperDocumentSchema = z.object({
  id: z.string(),
  metadata: z.object({
    title: z.string(),
    authors: z.array(z.string()).optional(),
    abstract: z.string().optional(),
  }),
  sections: z.array(PaperSectionSchema),
  blocks: z.array(PaperBlockSchema),
});

export type PaperBlockType = (typeof PAPER_BLOCK_TYPES)[number];
export type PaperBlock = z.infer<typeof PaperBlockSchema>;
export type PaperSection = z.infer<typeof PaperSectionSchema>;
export type PaperDocument = z.infer<typeof PaperDocumentSchema>;

export function parsePaperDocument(json: unknown): PaperDocument {
  return PaperDocumentSchema.parse(json);
}

import { z } from 'zod';

/** MinerU content_list.json 单条。不同版本字段可能不同，因此采用宽容解析。 */
export const MineruContentItemSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  latex: z.string().optional(),
  page_idx: z.number().int().optional(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  img_path: z.string().optional(),
  table_img_path: z.string().optional(),
  chart_img_path: z.string().optional(),
  caption: z.string().optional(),
  level: z.number().optional(),
}).catchall(z.unknown());

export const MineruContentListSchema = z.array(MineruContentItemSchema);

export const MineruMiddleJsonSchema = z.object({
  pdf_info: z.array(z.record(z.string(), z.unknown())).optional(),
  blocks: z.array(z.record(z.string(), z.unknown())).optional(),
}).catchall(z.unknown());

export const MineruTaskStatusSchema = z.object({
  status: z.string(),
  progress: z.number().optional(),
  message: z.string().optional(),
}).catchall(z.unknown());

export interface MineruImage {
  name: string;
  url?: string;
  localPath?: string;
}

export interface MineruParseResult {
  taskId: string;
  documentMd: string;
  contentList: z.infer<typeof MineruContentListSchema>;
  middleJson: z.infer<typeof MineruMiddleJsonSchema>;
  images: MineruImage[];
}

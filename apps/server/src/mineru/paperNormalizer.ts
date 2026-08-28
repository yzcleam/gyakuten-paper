import path from 'node:path';
import type { PaperBlock, PaperBlockType, PaperDocument, PaperSection } from '@paper-court/paper-schema';
import type { MineruParseResult } from './mineruTypes.js';

function slug(value: string): string {
  return value.trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]/g, '').slice(0, 60) || 'section';
}

function blockTypeFor(rawType: string, text: string | undefined, latex: string | undefined): PaperBlockType {
  const type = rawType.toLowerCase();
  if (type.includes('title')) return 'title';
  if (type.includes('heading') || type.includes('header')) return 'heading';
  if (type.includes('equation') || type.includes('formula') || latex) return 'equation';
  if (type.includes('image')) return 'image';
  if (type.includes('chart')) return 'chart';
  if (type.includes('table')) return 'table';
  if (type.includes('list')) return 'list';
  if (text && /^\s{0,4}#{1,6}\s+/.test(text)) return 'heading';
  return 'paragraph';
}

function headingLevel(text: string, rawLevel?: number): number {
  if (rawLevel) return Math.max(1, Math.min(6, rawLevel));
  const match = text?.match(/^\s{0,4}(#{1,6})\s+/);
  return match ? Math.max(1, Math.min(6, match[1]!.length)) : 1;
}

function titleOf(text: string): string {
  return text.replace(/^\s{0,4}#{1,6}\s+/, '').trim();
}

function parseSections(markdown: string): PaperSection[] {
  const sections: PaperSection[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^\s{0,4}(#{1,6})\s+(.+)$/);
    if (!match) continue;
    sections.push({
      id: `sec-${sections.length + 1}-${slug(match[2]!)}`,
      title: match[2]!.trim(),
      level: match[1]!.length,
    });
  }
  return sections;
}

/**
 * 将 MinerU 输出 NORMALIZE 成论文内部统一结构 PaperDocument。
 * 不直接向后续模块暴露 MinerU JSON。
 */
export function normalizeMineruResult(paperId: string, result: MineruParseResult): PaperDocument {
  const sections = parseSections(result.documentMd);

  let currentSection: PaperSection | null = null;
  const blocks: PaperBlock[] = result.contentList.map((item, index) => {
    const text = item.text ?? '';
    const type = blockTypeFor(item.type, text, item.latex);

    if (type === 'heading' || (type === 'title' && sections.length > 0)) {
      const title = titleOf(text || item.caption || '');
      currentSection =
        sections.find((section) => section.title === title) ??
        (title
          ? { id: `sec-auto-${index}-${slug(title)}`, title, level: headingLevel(text, item.level) }
          : currentSection);
      if (title && sections.length > 0 && !sections.some((section) => section.title === title)) {
        currentSection = { id: `sec-auto-${index}-${slug(title)}`, title, level: headingLevel(text, item.level) };
      }
    }

    const page = (item.page_idx ?? 0) + 1;
    const sectionPath = currentSection ? [currentSection.title] : [];

    let assetPath: string | undefined;
    const rawAsset = item.img_path ?? item.table_img_path ?? item.chart_img_path;
    if (rawAsset) {
      assetPath = path.posix.join('images', path.basename(rawAsset));
    }

    return {
      id: `page${page}:block${index + 1}`,
      type,
      page,
      bbox: item.bbox,
      content: text || undefined,
      latex: item.latex,
      assetPath,
      caption: item.caption,
      sectionPath,
    };
  });

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    if (i > 0) block.previousBlockId = blocks[i - 1]!.id;
    if (i + 1 < blocks.length) block.nextBlockId = blocks[i + 1]!.id;
  }

  const firstTitle = result.documentMd
    .split(/\r?\n/)
    .map((line) => line.match(/^#\s+(.+)$/)?.[1])
    .find((title): title is string => Boolean(title));
  const firstParagraph = blocks.find((block) => block.type === 'paragraph')?.content;

  const sectionAssignments = sections.slice(0);
  for (const block of blocks) {
    if (block.type === 'heading') {
      const found = sectionAssignments.findIndex((section) => section.title === titleOf(block.content ?? ''));
      if (found >= 0) {
        sectionAssignments[found] = { ...sectionAssignments[found]!, startBlockId: sectionAssignments[found]!.startBlockId ?? block.id };
      }
    }
  }

  return {
    id: paperId,
    metadata: {
      title: firstTitle ?? firstParagraph?.slice(0, 80) ?? `Paper ${paperId}`,
      authors: [],
      abstract: firstParagraph,
    },
    sections: sectionAssignments.length > 0 ? sectionAssignments : sections,
    blocks,
  };
}

export function paperDocumentToJson(paper: PaperDocument): string {
  return JSON.stringify(paper, null, 2);
}

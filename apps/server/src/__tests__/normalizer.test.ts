import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMockMineruResult } from '../mineru/mockMineru.js';
import { normalizeMineruResult } from '../mineru/paperNormalizer.js';

function tempPdf(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-court-test-'));
  const file = path.join(dir, 'sample.pdf');
  fs.writeFileSync(file, Buffer.from('%PDF-1.4 test'));
  return file;
}

describe('paper normalizer', () => {
  it('normalizes MinerU output into a traceable PaperDocument', () => {
    const result = createMockMineruResult(tempPdf());
    const paper = normalizeMineruResult('paper-test', result);

    expect(paper.metadata.title).toContain('Digital Infrastructure');
    expect(paper.blocks.length).toBeGreaterThan(5);
    expect(paper.blocks.some((b) => b.type === 'equation' && b.latex)).toBe(true);
    expect(paper.blocks.some((b) => b.type === 'image' && b.assetPath === 'images/figure3.svg')).toBe(true);
    expect(paper.blocks.some((b) => b.type === 'heading')).toBe(true);
  });

  it('links previous and next block ids', () => {
    const paper = normalizeMineruResult('paper-test', createMockMineruResult(tempPdf()));
    for (let i = 1; i < paper.blocks.length; i += 1) {
      expect(paper.blocks[i]!.previousBlockId).toBe(paper.blocks[i - 1]!.id);
    }
    for (let i = 0; i < paper.blocks.length - 1; i += 1) {
      expect(paper.blocks[i]!.nextBlockId).toBe(paper.blocks[i + 1]!.id);
    }
  });
});

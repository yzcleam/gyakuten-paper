import { describe, expect, it } from 'vitest';
import { parsePaperDocument } from '../index.js';

describe('paper schema', () => {
  it('parses a normalized paper document', () => {
    const doc = parsePaperDocument({
      id: 'paper_1',
      metadata: { title: 'A Paper', authors: ['A', 'B'], abstract: 'abstract' },
      sections: [{ id: 's1', title: 'Intro', level: 1, startBlockId: 'b1' }],
      blocks: [
        { id: 'b1', type: 'heading', page: 1, content: 'Introduction', sectionPath: ['Intro'] },
        { id: 'b2', type: 'paragraph', page: 1, content: 'text', sectionPath: ['Intro'] },
        { id: 'b3', type: 'equation', page: 2, latex: 'x=y', sectionPath: ['Methods'] },
      ],
    });
    expect(doc.metadata.title).toBe('A Paper');
    expect(doc.blocks).toHaveLength(3);
    expect(doc.blocks[2]?.latex).toBe('x=y');
  });

  it('rejects invalid block type', () => {
    expect(() =>
      parsePaperDocument({
        id: 'p',
        metadata: { title: 'x' },
        sections: [],
        blocks: [{ id: 'b', type: 'unknown', page: 1, sectionPath: [] }],
      }),
    ).toThrow();
  });
});

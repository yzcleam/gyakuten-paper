import { describe, expect, it } from 'vitest';
import { countTokenChars, sliceTokens, tokenizeRichText } from './richText';

describe('rich text typewriter tokens', () => {
  it('parses color markup without leaking tags', () => {
    const tokens = tokenizeRichText('<red>异议！</red>这是普通文本');
    expect(tokens).toEqual([
      { text: '异议！', color: 'red' },
      { text: '这是普通文本', color: undefined },
    ]);
    expect(countTokenChars(tokens)).toBe(9);
  });

  it('slices across color boundaries for typewriter display', () => {
    const tokens = tokenizeRichText('<yellow>等等！</yellow>继续');
    expect(sliceTokens(tokens, 4)).toEqual([
      { text: '等等！', color: 'yellow' },
      { text: '继', color: undefined },
    ]);
    expect(sliceTokens(tokens, 5)).toEqual([
      { text: '等等！', color: 'yellow' },
      { text: '继续', color: undefined },
    ]);
  });
});

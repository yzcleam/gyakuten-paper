import type { ReactNode } from 'react';
import { useMemo } from 'react';

export interface RichToken {
  text: string;
  color?: 'red' | 'yellow' | 'green' | 'white';
}

const MARKUP = /<(red|yellow|green|white)>([\s\S]*?)<\/\1>/g;

export function tokenizeRichText(text: string): RichToken[] {
  const tokens: RichToken[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(MARKUP)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      tokens.push({ text: text.slice(lastIndex, index) });
    }
    tokens.push({ text: match[2] ?? '', color: match[1] as RichToken['color'] });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) {
    tokens.push({ text: text.slice(lastIndex) });
  }
  if (tokens.length === 0) tokens.push({ text });
  return tokens;
}

export function countTokenChars(tokens: RichToken[]): number {
  return tokens.reduce((sum, token) => sum + [...token.text].length, 0);
}

export function sliceTokens(tokens: RichToken[], maxChars: number): RichToken[] {
  let remaining = maxChars;
  const result: RichToken[] = [];
  for (const token of tokens) {
    if (remaining <= 0) break;
    const chars = [...token.text];
    if (chars.length <= remaining) {
      result.push(token);
      remaining -= chars.length;
    } else {
      result.push({ text: chars.slice(0, remaining).join(''), color: token.color });
      remaining = 0;
    }
  }
  return result;
}

export interface RichTextProps {
  text: string;
  visibleChars?: number;
  className?: string;
}

export function RichText({ text, visibleChars, className }: RichTextProps): ReactNode {
  const tokens = useMemo(() => tokenizeRichText(text), [text]);
  const shown = useMemo(
    () => (visibleChars === undefined ? tokens : sliceTokens(tokens, visibleChars)),
    [tokens, visibleChars],
  );

  return (
    <span className={className}>
      {shown.map((token, index) => {
        const key = `${index}-${token.text.slice(0, 6)}`;
        if (!token.color) return <span key={key}>{token.text}</span>;
        return (
          <span key={key} className={`rich-${token.color}`}>
            {token.text}
          </span>
        );
      })}
    </span>
  );
}

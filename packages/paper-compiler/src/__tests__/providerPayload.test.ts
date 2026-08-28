import { describe, expect, it } from 'vitest';
import { buildUserMessage } from '../provider.js';

describe('vision image upload compatibility', () => {
  it('returns plain text when no images are provided', () => {
    expect(buildUserMessage('hello')).toBe('hello');
  });

  it('builds OpenAI image_url content with base64 data URL', () => {
    const message = buildUserMessage('read this image', [
      { data: 'abc', mimeType: 'image/jpeg' },
    ]);
    expect(Array.isArray(message)).toBe(true);
    const parts = message as Array<Record<string, unknown>>;
    expect(parts[0]).toEqual({ type: 'text', text: 'read this image' });
    expect(parts[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,abc' },
    });
  });

  it('passes remote image URLs through unchanged', () => {
    const message = buildUserMessage('read this image', [
      { url: 'https://example.com/figure.png' },
    ]);
    const parts = message as Array<Record<string, unknown>>;
    expect((parts[0] as Record<string, unknown>).type).toBe('text');
    expect(parts[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'https://example.com/figure.png' },
    });
  });
});

import type { Snippet } from '../youtube/caption-client';
import { chunkSnippets } from './chunks';

function longSnippets(): Snippet[] {
  return Array.from({ length: 6 }, (_, i) => ({
    text: `part ${i} ${'x'.repeat(40)}`,
    start: i * 10,
    duration: 9,
  }));
}

describe('chunkSnippets', () => {
  it('NOTE-08 covers every snippet once when transcript text exceeds 6000 characters', () => {
    const snippets: Snippet[] = [
      { text: 'a'.repeat(4000), start: 0, duration: 1 },
      { text: 'b'.repeat(4000), start: 1, duration: 1 },
    ];
    const chunks = chunkSnippets(snippets);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(snippets);
  });

  it('NOTE-08 keeps a single snippet longer than the limit in its own chunk', () => {
    const snippets: Snippet[] = [
      { text: 'short', start: 0, duration: 1 },
      { text: 'y'.repeat(6001), start: 1, duration: 1 },
      { text: 'tail', start: 2, duration: 1 },
    ];
    const chunks = chunkSnippets(snippets);
    expect(chunks.some((chunk) => chunk.length === 1 && chunk[0]?.start === 1)).toBe(
      true,
    );
    expect(chunks.flat()).toEqual(snippets);
  });

  it('NOTE-08 chunks the long fixture in order', () => {
    const snippets = longSnippets();
    expect(chunkSnippets(snippets, 80).flat().map((s) => s.start)).toEqual(
      snippets.map((s) => s.start),
    );
  });
});

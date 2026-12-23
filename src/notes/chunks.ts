import type { Snippet } from '../youtube/caption-client';

export const CHUNK_CHARS = 6000;

export function chunkSnippets(
  snippets: Snippet[],
  limit = CHUNK_CHARS,
): Snippet[][] {
  const chunks: Snippet[][] = [];
  let current: Snippet[] = [];
  let size = 0;
  for (const snippet of snippets) {
    const cost = snippet.text.length + 1;
    if (current.length > 0 && size + cost > limit) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(snippet);
    size += cost;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

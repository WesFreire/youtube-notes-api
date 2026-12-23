import type { MetadataClient, VideoMetadata } from './metadata-client';

const OEMBED_TIMEOUT_MS = 10_000;

export class OEmbedMetadataClient implements MetadataClient {
  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetch(videoId: string): Promise<VideoMetadata | null> {
    const url =
      'https://www.youtube.com/oembed?url=' +
      encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`) +
      '&format=json';
    try {
      const response = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
      });
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as {
        title?: unknown;
        author_name?: unknown;
      };
      if (typeof data.title !== 'string' || typeof data.author_name !== 'string') {
        return null;
      }
      return { title: data.title, channel: data.author_name };
    } catch {
      return null;
    }
  }
}

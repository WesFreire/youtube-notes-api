const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const PATH_PREFIXES = ['/shorts/', '/embed/', '/live/'];

export class InvalidVideoUrl extends Error {
  constructor(url: string) {
    super(url);
    this.name = 'InvalidVideoUrl';
  }
}

export function parseVideoId(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new InvalidVideoUrl(url);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new InvalidVideoUrl(url);
  }

  const host = parsed.hostname.toLowerCase();
  let candidate: string | undefined;

  if (host === 'youtu.be') {
    candidate = parsed.pathname.replace(/^\//, '').split('/')[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v') ?? undefined;
    } else {
      for (const prefix of PATH_PREFIXES) {
        if (parsed.pathname.startsWith(prefix)) {
          candidate = parsed.pathname.slice(prefix.length).split('/')[0];
          break;
        }
      }
    }
  }

  if (candidate === undefined || !VIDEO_ID.test(candidate)) {
    throw new InvalidVideoUrl(url);
  }
  return candidate;
}

import { YoutubeTranscript } from 'youtube-transcript-plus';
import type {
  CaptionClient,
  CaptionTrack,
  FetchedCaptions,
  Snippet,
} from './caption-client';

const CAPTION_TIMEOUT_MS = 30_000;

export type CaptionFetch = (params: {
  url: string;
  lang?: string;
  userAgent?: string;
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}) => Promise<Response>;

export type CaptionAdapterDeps = {
  videoFetch?: CaptionFetch;
  playerFetch?: CaptionFetch;
  transcriptFetch?: CaptionFetch;
};

type PlayerTrack = {
  baseUrl?: string;
  url?: string;
  languageCode?: string;
  kind?: string;
  name?: {
    runs?: Array<{ text?: string }>;
    simpleText?: string;
  };
};

type PlayerJson = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { videoId?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: { captionTracks?: PlayerTrack[] };
  };
  playerCaptionsTracklistRenderer?: { captionTracks?: PlayerTrack[] };
};

type Capture = {
  playerJson: PlayerJson;
  tracks: PlayerTrack[];
};

const XML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(?:amp|lt|gt|quot|apos|#39);/g,
    (match) => XML_ENTITIES[match] ?? match,
  );
}

function captionTracks(playerJson: PlayerJson): PlayerTrack[] {
  return (
    playerJson.captions?.playerCaptionsTracklistRenderer?.captionTracks ??
    playerJson.playerCaptionsTracklistRenderer?.captionTracks ??
    []
  );
}

function trackLanguage(track: PlayerTrack): string {
  return (
    track.name?.runs?.[0]?.text ??
    track.name?.simpleText ??
    track.languageCode ??
    ''
  );
}

function parseTimedText(xml: string): Snippet[] {
  const snippets: Snippet[] = [];
  const pattern =
    /<text start="([^"]*)"(?: dur="([^"]*)")?[^>]*>([\s\S]*?)<\/text>/g;
  for (const match of xml.matchAll(pattern)) {
    snippets.push({
      text: decodeXmlEntities(match[3] ?? ''),
      start: Number.parseFloat(match[1] ?? '0'),
      duration:
        match[2] === undefined ? 0 : Number.parseFloat(match[2]),
    });
  }
  return snippets;
}

async function defaultFetch(params: {
  url: string;
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<Response> {
  return fetch(params.url, {
    method: params.method ?? 'GET',
    body: params.body,
    headers: params.headers,
    signal: params.signal ?? AbortSignal.timeout(CAPTION_TIMEOUT_MS),
  });
}

export class YoutubeTranscriptPlusCaptionClient implements CaptionClient {
  private readonly captures = new Map<string, Capture>();

  constructor(private readonly deps: CaptionAdapterDeps = {}) {}

  async listTracks(videoId: string): Promise<CaptionTrack[]> {
    const capture = await this.capturePlayer(videoId);
    return capture.tracks.map((track) => ({
      language: trackLanguage(track),
      language_code: track.languageCode ?? '',
      is_generated: track.kind === 'asr',
    }));
  }

  async fetchTrack(
    videoId: string,
    languageCode: string,
    isGenerated: boolean,
  ): Promise<FetchedCaptions> {
    const capture =
      this.captures.get(videoId) ?? (await this.capturePlayer(videoId));
    const selected = capture.tracks.find(
      (track) =>
        track.languageCode === languageCode &&
        (track.kind === 'asr') === isGenerated,
    );
    if (selected === undefined) {
      throw new Error('Ingest failed');
    }

    const rawUrl = selected.baseUrl ?? selected.url;
    if (rawUrl === undefined) {
      throw new Error('Ingest failed');
    }
    const transcriptUrl = rawUrl.replace(/&fmt=[^&]+/, '');
    const transcriptFetch = this.deps.transcriptFetch ?? defaultFetch;
    const response = await transcriptFetch({
      url: transcriptUrl,
      signal: AbortSignal.timeout(CAPTION_TIMEOUT_MS),
    });
    const xml = await response.text();
    return {
      video_id: videoId,
      language: trackLanguage(selected),
      language_code: languageCode,
      is_generated: isGenerated,
      snippets: parseTimedText(xml),
    };
  }

  private async capturePlayer(videoId: string): Promise<Capture> {
    let captured: PlayerJson | undefined;
    const playerFetch = this.deps.playerFetch ?? defaultFetch;
    const videoFetch = this.deps.videoFetch ?? defaultFetch;

    const transcript = new YoutubeTranscript({
      videoFetch,
      playerFetch: async (params) => {
        const response = await playerFetch(params);
        const clone = response.clone();
        captured = (await clone.json()) as PlayerJson;
        return response;
      },
    });

    await transcript.listLanguages(videoId);

    if (captured === undefined) {
      throw new Error('Ingest failed');
    }

    const capture: Capture = {
      playerJson: captured,
      tracks: captionTracks(captured),
    };
    this.captures.set(videoId, capture);
    return capture;
  }
}

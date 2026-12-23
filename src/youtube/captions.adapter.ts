import {
  YoutubeTranscript,
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptNotAvailableError,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
  YoutubeTranscriptVideoUnavailableError,
} from 'youtube-transcript-plus';
import type {
  CaptionClient,
  CaptionTrack,
  FetchedCaptions,
  Snippet,
} from './caption-client';
import {
  AgeRestricted,
  CaptionConnection,
  CaptionTimeout,
  IngestFailed,
  NoTranscript,
  RequestBlocked,
  TranscriptsDisabled,
  VideoUnavailable,
} from './caption-errors';

const CAPTION_TIMEOUT_MS = 30_000;
const AGE_REASON = 'This video may be inappropriate for some users.';
const BOT_REASON = 'Sign in to confirm you’re not a bot';
const UNAVAILABLE_REASON = 'This video is unavailable';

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
      duration: match[2] === undefined ? 0 : Number.parseFloat(match[2]),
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

function mapPlayability(playerJson: PlayerJson | undefined): void {
  const status = playerJson?.playabilityStatus?.status;
  const reason = playerJson?.playabilityStatus?.reason;
  if (status === 'LOGIN_REQUIRED' && reason === AGE_REASON) {
    throw new AgeRestricted();
  }
  if (status === 'LOGIN_REQUIRED' && reason === BOT_REASON) {
    throw new RequestBlocked();
  }
  if (status === 'ERROR' && reason === UNAVAILABLE_REASON) {
    throw new VideoUnavailable();
  }
  if (status === 'LOGIN_REQUIRED') {
    throw new IngestFailed();
  }
}

async function retryTransient<T>(work: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      last = error;
      if (
        !(error instanceof CaptionTimeout) &&
        !(error instanceof CaptionConnection)
      ) {
        throw error;
      }
    }
  }
  throw last;
}

function mapLibraryError(error: unknown, blocked: boolean): never {
  if (blocked) {
    throw new RequestBlocked();
  }
  if (error instanceof YoutubeTranscriptTooManyRequestError) {
    throw new RequestBlocked();
  }
  if (error instanceof YoutubeTranscriptVideoUnavailableError) {
    throw new VideoUnavailable();
  }
  if (error instanceof YoutubeTranscriptDisabledError) {
    throw new TranscriptsDisabled();
  }
  if (error instanceof YoutubeTranscriptNotAvailableLanguageError) {
    throw new NoTranscript();
  }
  if (error instanceof YoutubeTranscriptNotAvailableError) {
    throw new NoTranscript();
  }
  if (error instanceof AgeRestricted) {
    throw error;
  }
  if (error instanceof RequestBlocked) {
    throw error;
  }
  if (error instanceof VideoUnavailable) {
    throw error;
  }
  if (error instanceof TranscriptsDisabled) {
    throw error;
  }
  if (error instanceof IngestFailed) {
    throw error;
  }
  if (error instanceof NoTranscript) {
    throw error;
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    throw new CaptionTimeout();
  }
  if (error instanceof Error && error.name === 'AbortError') {
    throw new CaptionTimeout();
  }
  if (isConnectionError(error)) {
    throw new CaptionConnection();
  }
  throw new IngestFailed();
}

function isConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (
    error.name === 'CaptionConnection' ||
    error.name === 'FetchError' ||
    error.message.includes('fetch failed') ||
    error.message.includes('ECONNREFUSED') ||
    error.message.includes('ENOTFOUND') ||
    error.message.includes('ECONNRESET')
  ) {
    return true;
  }
  return error.name === 'TypeError' && error.message.includes('fetch');
}

export class YoutubeTranscriptPlusCaptionClient implements CaptionClient {
  private readonly captures = new Map<string, Capture>();

  constructor(private readonly deps: CaptionAdapterDeps = {}) {}

  async listTracks(videoId: string): Promise<CaptionTrack[]> {
    const capture = await retryTransient(() => this.capturePlayer(videoId));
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
    this.assertVideoId(videoId, capture.playerJson);
    const selected = capture.tracks.find(
      (track) =>
        track.languageCode === languageCode &&
        (track.kind === 'asr') === isGenerated,
    );
    if (selected === undefined) {
      throw new NoTranscript();
    }

    const rawUrl = selected.baseUrl ?? selected.url;
    if (rawUrl === undefined) {
      throw new IngestFailed();
    }
    const transcriptUrl = rawUrl.replace(/&fmt=[^&]+/, '');
    const transcriptFetch = this.deps.transcriptFetch ?? defaultFetch;
    return retryTransient(async () => {
      try {
        const response = await transcriptFetch({
          url: transcriptUrl,
          signal: AbortSignal.timeout(CAPTION_TIMEOUT_MS),
        });
        if (response.status === 429) {
          throw new RequestBlocked();
        }
        if (!response.ok) {
          throw new NoTranscript();
        }
        const xml = await response.text();
        return {
          video_id: videoId,
          language: trackLanguage(selected),
          language_code: languageCode,
          is_generated: isGenerated,
          snippets: parseTimedText(xml),
        };
      } catch (error) {
        mapLibraryError(error, error instanceof RequestBlocked);
      }
    });
  }

  private async capturePlayer(videoId: string): Promise<Capture> {
    let captured: PlayerJson | undefined;
    let blocked = false;
    const playerFetch = this.deps.playerFetch ?? defaultFetch;
    const videoFetch = this.deps.videoFetch ?? defaultFetch;

    const transcript = new YoutubeTranscript({
      videoFetch: async (params) => {
        const response = await videoFetch(params);
        if (response.status === 429) {
          blocked = true;
        }
        return response;
      },
      playerFetch: async (params) => {
        const response = await playerFetch(params);
        if (response.status === 429) {
          blocked = true;
        }
        const clone = response.clone();
        try {
          captured = (await clone.json()) as PlayerJson;
        } catch {
          captured = undefined;
        }
        return response;
      },
    });

    try {
      await transcript.listLanguages(videoId);
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new CaptionTimeout();
      }
      if (isConnectionError(error)) {
        throw new CaptionConnection();
      }
      if (blocked) {
        throw new RequestBlocked();
      }
      mapPlayability(captured);
      this.assertVideoId(videoId, captured);
      mapLibraryError(error, blocked);
    }

    if (blocked) {
      throw new RequestBlocked();
    }
    mapPlayability(captured);
    this.assertVideoId(videoId, captured);

    if (captured === undefined) {
      throw new IngestFailed();
    }

    const capture: Capture = {
      playerJson: captured,
      tracks: captionTracks(captured),
    };
    this.captures.set(videoId, capture);
    return capture;
  }

  private assertVideoId(videoId: string, playerJson: PlayerJson | undefined): void {
    const capturedId = playerJson?.videoDetails?.videoId;
    if (capturedId !== undefined && capturedId !== videoId) {
      throw new IngestFailed();
    }
  }
}

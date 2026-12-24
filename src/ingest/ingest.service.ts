import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import {
  CAPTION_CLIENT,
  type CaptionClient,
} from '../youtube/caption-client';
import {
  AgeRestricted,
  CaptionConnection,
  CaptionTimeout,
  IngestFailed,
  NoTranscript,
  RequestBlocked,
  TranscriptsDisabled,
  VideoUnavailable,
} from '../youtube/caption-errors';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../youtube/metadata-client';
import { InvalidVideoUrl, parseVideoId } from '../youtube/urls';
import { ArtifactStore } from '../storage/artifact.store';
import { resolveEffectiveLanguage } from './effective-language';
import type { MetadataDocument, TranscriptDocument } from './models';
import { LanguageNotFound, selectTrack } from './select-track';

export type IngestResult = {
  ok: boolean;
  output_dir: string | null;
  warnings: string[];
  error_message: string | null;
};

@Injectable()
export class IngestService {
  constructor(
    @Inject(CAPTION_CLIENT) private readonly captions: CaptionClient,
    @Inject(METADATA_CLIENT) private readonly metadata: MetadataClient,
    private readonly store: ArtifactStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(
    url: string,
    language: string | undefined,
    refresh: boolean,
    store: ArtifactStore = this.store,
  ): Promise<IngestResult> {
    let videoId: string;
    try {
      videoId = parseVideoId(url);
    } catch (error) {
      if (error instanceof InvalidVideoUrl) {
        return failure('Invalid YouTube video URL');
      }
      throw error;
    }

    const effectiveLanguage = resolveEffectiveLanguage(
      language,
      this.config.language,
    );

    return store.withLock(videoId, async () => {
      if (!refresh && store.directoryExists(videoId)) {
        const cached = await store.readValidIngest(videoId);
        if (cached === null) {
          return failure(
            `Stored files for video ${videoId} are invalid; run youtube-notes ingest ${url} --refresh`,
          );
        }
        const languageMatches =
          effectiveLanguage === undefined ||
          cached.transcript.language_code === effectiveLanguage;
        if (languageMatches) {
          const warnings: string[] = [];
          if (cached.transcript.is_generated) {
            warnings.push(
              `Warning: captions for ${videoId} are auto-generated`,
            );
          }
          return {
            ok: true,
            output_dir: store.videoDir(videoId),
            warnings,
            error_message: null,
          };
        }
      }

      try {
        const tracks = await this.captions.listTracks(videoId);
        const track = selectTrack(tracks, effectiveLanguage);
        const fetched = await this.captions.fetchTrack(
          videoId,
          track.language_code,
          track.is_generated,
        );
        if (fetched.snippets.length === 0) {
          return failure(`No transcript available for video ${videoId}`);
        }
        const meta = await this.metadata.fetch(videoId);
        const warnings: string[] = [];
        if (fetched.is_generated) {
          warnings.push(`Warning: captions for ${videoId} are auto-generated`);
        }
        const title = meta?.title ?? videoId;
        const channel = meta?.channel ?? videoId;
        if (meta === null) {
          warnings.push(
            `Warning: could not fetch video metadata for ${videoId}`,
          );
        }
        const transcript: TranscriptDocument = {
          video_id: videoId,
          language: fetched.language,
          language_code: fetched.language_code,
          is_generated: fetched.is_generated,
          snippets: fetched.snippets,
        };
        const metadata: MetadataDocument = {
          video_id: videoId,
          source_url: url,
          title,
          channel,
        };
        const published = await store.publishUnlocked(
          transcript,
          metadata,
        );
        if (published.removedNotes) {
          warnings.push(
            `Warning: removed study notes for ${videoId}; run youtube-notes notes ${url} to regenerate`,
          );
        }
        return {
          ok: true,
          output_dir: published.path,
          warnings,
          error_message: null,
        };
      } catch (error) {
        return failure(captionErrorMessage(error, videoId, effectiveLanguage));
      }
    });
  }
}

function captionErrorMessage(
  error: unknown,
  videoId: string,
  language: string | undefined,
): string {
  if (error instanceof LanguageNotFound) {
    return `No transcript available for language ${error.language} on video ${videoId}`;
  }
  if (error instanceof NoTranscript) {
    return `No transcript available for video ${videoId}`;
  }
  if (error instanceof RequestBlocked) {
    return 'YouTube blocked the transcript request from this network';
  }
  if (error instanceof VideoUnavailable) {
    return `Video ${videoId} is unavailable`;
  }
  if (error instanceof TranscriptsDisabled) {
    return `Transcripts are disabled for video ${videoId}`;
  }
  if (error instanceof AgeRestricted) {
    return `Video ${videoId} is age-restricted and transcripts cannot be fetched`;
  }
  if (
    error instanceof IngestFailed ||
    error instanceof CaptionTimeout ||
    error instanceof CaptionConnection
  ) {
    return 'Ingest failed';
  }
  void language;
  return 'Ingest failed';
}

function failure(message: string): IngestResult {
  return {
    ok: false,
    output_dir: null,
    warnings: [],
    error_message: message,
  };
}

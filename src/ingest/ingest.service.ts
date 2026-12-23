import { Inject, Injectable } from '@nestjs/common';
import {
  CAPTION_CLIENT,
  type CaptionClient,
  type CaptionTrack,
} from '../youtube/caption-client';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../youtube/metadata-client';
import { InvalidVideoUrl, parseVideoId } from '../youtube/urls';
import { ArtifactStore } from '../storage/artifact.store';
import type { MetadataDocument, TranscriptDocument } from './models';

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
  ) {}

  async run(
    url: string,
    language: string | undefined,
    refresh: boolean,
  ): Promise<IngestResult> {
    void refresh;
    let videoId: string;
    try {
      videoId = parseVideoId(url);
    } catch (error) {
      if (error instanceof InvalidVideoUrl) {
        return failure('Invalid YouTube video URL');
      }
      throw error;
    }

    const tracks = await this.captions.listTracks(videoId);
    const track = pickTrack(tracks, language);
    const fetched = await this.captions.fetchTrack(
      videoId,
      track.language_code,
      track.is_generated,
    );
    const meta = await this.metadata.fetch(videoId);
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
      title: meta?.title ?? videoId,
      channel: meta?.channel ?? videoId,
    };
    const outputDir = await this.store.publish(transcript, metadata);
    return {
      ok: true,
      output_dir: outputDir,
      warnings: [],
      error_message: null,
    };
  }
}

function pickTrack(
  tracks: CaptionTrack[],
  language: string | undefined,
): CaptionTrack {
  if (language !== undefined && language !== '') {
    const match = tracks.find((track) => track.language_code === language);
    if (match !== undefined) {
      return match;
    }
  }
  const first = tracks[0];
  if (first === undefined) {
    throw new Error('Ingest failed');
  }
  return first;
}

function failure(message: string): IngestResult {
  return {
    ok: false,
    output_dir: null,
    warnings: [],
    error_message: message,
  };
}

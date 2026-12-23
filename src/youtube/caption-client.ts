export const CAPTION_CLIENT = 'CAPTION_CLIENT';

export type CaptionTrack = {
  language: string;
  language_code: string;
  is_generated: boolean;
};

export type Snippet = {
  text: string;
  start: number;
  duration: number;
};

export type FetchedCaptions = {
  video_id: string;
  language: string;
  language_code: string;
  is_generated: boolean;
  snippets: Snippet[];
};

export interface CaptionClient {
  listTracks(videoId: string): Promise<CaptionTrack[]>;
  fetchTrack(
    videoId: string,
    languageCode: string,
    isGenerated: boolean,
  ): Promise<FetchedCaptions>;
}

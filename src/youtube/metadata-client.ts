export const METADATA_CLIENT = 'METADATA_CLIENT';

export type VideoMetadata = {
  title: string;
  channel: string;
};

export interface MetadataClient {
  fetch(videoId: string): Promise<VideoMetadata | null>;
}

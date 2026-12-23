import { Module } from '@nestjs/common';
import { CAPTION_CLIENT } from './caption-client';
import { YoutubeTranscriptPlusCaptionClient } from './captions.adapter';
import { METADATA_CLIENT } from './metadata-client';
import { OEmbedMetadataClient } from './metadata.adapter';

@Module({
  providers: [
    {
      provide: CAPTION_CLIENT,
      useClass: YoutubeTranscriptPlusCaptionClient,
    },
    {
      provide: METADATA_CLIENT,
      useClass: OEmbedMetadataClient,
    },
  ],
  exports: [CAPTION_CLIENT, METADATA_CLIENT],
})
export class YoutubeModule {}

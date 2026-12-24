import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../src/storage/artifact.store';
import { YoutubeTranscriptPlusCaptionClient } from '../src/youtube/captions.adapter';
import { OEmbedMetadataClient } from '../src/youtube/metadata.adapter';
import { IngestService } from '../src/ingest/ingest.service';

describe('live ingest', () => {
  it('ING-05 live ingest snippets include start and duration', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-live-'));
    const service = new IngestService(
      new YoutubeTranscriptPlusCaptionClient(),
      new OEmbedMetadataClient(),
      new ArtifactStore(dataDir),
      {
        port: 3000,
        dataDir,
        model: undefined,
        apiKey: undefined,
        openaiBaseUrl: undefined,
        language: undefined,
        jobConcurrency: 1,
        logLevel: 'info',
        jwtSecret: 'test-jwt-secret-must-be-32chars!',
        cookiePath: '/backend',
        cookieSecure: false,
        allowedOrigins: ['http://127.0.0.1:3001'],
      },
    );

    const result = await service.run(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      undefined,
      false,
    );
    expect(result.ok).toBe(true);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'transcript.json'), 'utf8'),
    ) as {
      snippets: Array<{ text: string; start: number; duration: number }>;
    };
    expect(transcript.snippets.length).toBeGreaterThan(0);
    expect(typeof transcript.snippets[0]?.start).toBe('number');
    expect(typeof transcript.snippets[0]?.duration).toBe('number');
  });
});

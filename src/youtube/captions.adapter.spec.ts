import { YoutubeTranscript } from 'youtube-transcript-plus';
import { YoutubeTranscriptPlusCaptionClient } from './captions.adapter';

const VIDEO_ID = 'dQw4w9WgXcQ';
const MANUAL_URL = 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en';
const GENERATED_URL =
  'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&kind=asr';

function watchPage(): Response {
  return new Response('"INNERTUBE_API_KEY":"test-key"', { status: 200 });
}

function playerJson(videoId = VIDEO_ID) {
  return {
    playabilityStatus: { status: 'OK' },
    videoDetails: { videoId },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          {
            baseUrl: MANUAL_URL,
            languageCode: 'en',
            name: { runs: [{ text: 'English' }] },
          },
          {
            baseUrl: GENERATED_URL,
            languageCode: 'en',
            kind: 'asr',
            name: { simpleText: 'English (auto-generated)' },
          },
        ],
      },
    },
  };
}

function xmlBody(): string {
  return (
    '<?xml version="1.0" encoding="utf-8" ?>' +
    '<transcript>' +
    '<text start="1.36" dur="1.68">[♪♪♪]</text>' +
    '<text start="3.04" dur="2.2">Hello &amp; welcome</text>' +
    '</transcript>'
  );
}

describe('YoutubeTranscriptPlusCaptionClient', () => {
  it('ING-31 passes the parsed 11-character video id to list and fetch and does not use fetchTranscript as the selector', async () => {
    const fetchTranscript = jest.spyOn(
      YoutubeTranscript.prototype,
      'fetchTranscript',
    );
    const seenWatchUrls: string[] = [];
    const downloaded: string[] = [];
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async ({ url }) => {
        seenWatchUrls.push(url);
        return watchPage();
      },
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      transcriptFetch: async ({ url }) => {
        downloaded.push(url);
        return new Response(xmlBody(), { status: 200 });
      },
    });

    const tracks = await client.listTracks(VIDEO_ID);
    const fetched = await client.fetchTrack(VIDEO_ID, 'en', false);

    expect(seenWatchUrls).toEqual([
      `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    ]);
    expect(tracks.map((track) => track.language_code)).toEqual(['en', 'en']);
    expect(fetched.video_id).toBe(VIDEO_ID);
    expect(downloaded).toHaveLength(1);
    expect(downloaded[0]).toContain('lang=en');
    expect(fetchTranscript).not.toHaveBeenCalled();
    fetchTranscript.mockRestore();
  });

  it('ING-34 clones the player Response, parses the clone, and returns the original unread body', async () => {
    let originalBodyUsedAfterHook: boolean | undefined;
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => watchPage(),
      playerFetch: async () => {
        const response = new Response(JSON.stringify(playerJson()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
        const originalJson = response.json.bind(response);
        response.json = async () => {
          originalBodyUsedAfterHook = response.bodyUsed;
          return originalJson();
        };
        return response;
      },
      transcriptFetch: async () => new Response(xmlBody(), { status: 200 }),
    });

    const tracks = await client.listTracks(VIDEO_ID);

    expect(tracks).toHaveLength(2);
    expect(tracks[0]).toEqual({
      language: 'English',
      language_code: 'en',
      is_generated: false,
    });
    expect(originalBodyUsedAfterHook).toBe(false);
  });

  it('ING-05 maps timedtext start and duration onto stored snippet fields', async () => {
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => watchPage(),
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      transcriptFetch: async () => new Response(xmlBody(), { status: 200 }),
    });

    await client.listTracks(VIDEO_ID);
    const fetched = await client.fetchTrack(VIDEO_ID, 'en', false);

    expect(fetched.snippets).toEqual([
      { text: '[♪♪♪]', start: 1.36, duration: 1.68 },
      { text: 'Hello & welcome', start: 3.04, duration: 2.2 },
    ]);
  });

  it('ING-27 downloads the track whose language_code and is_generated match the selection', async () => {
    const downloaded: string[] = [];
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => watchPage(),
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      transcriptFetch: async ({ url }) => {
        downloaded.push(url);
        return new Response(xmlBody(), { status: 200 });
      },
    });

    await client.listTracks(VIDEO_ID);
    const manual = await client.fetchTrack(VIDEO_ID, 'en', false);
    const generated = await client.fetchTrack(VIDEO_ID, 'en', true);

    expect(manual.is_generated).toBe(false);
    expect(generated.is_generated).toBe(true);
    expect(downloaded).toEqual([MANUAL_URL, GENERATED_URL]);
  });
});


import { YoutubeTranscriptPlusCaptionClient } from './captions.adapter';
import { RequestBlocked } from './caption-errors';

const VIDEO_ID = 'dQw4w9WgXcQ';

function playerJson() {
  return {
    playabilityStatus: { status: 'OK' },
    videoDetails: { videoId: VIDEO_ID },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          {
            baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en',
            languageCode: 'en',
            name: { simpleText: 'English' },
          },
        ],
      },
    },
  };
}

describe('caption retries', () => {
  it('ING-24 retries timeout or connection failures up to 3 attempts total', async () => {
    let attempts = 0;
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => {
        attempts += 1;
        const error = new Error('timed out');
        error.name = 'TimeoutError';
        throw error;
      },
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), { status: 200 }),
      transcriptFetch: async () =>
        new Response('<text start="0" dur="1">Hi</text>', { status: 200 }),
    });

    await expect(client.listTracks(VIDEO_ID)).rejects.toMatchObject({
      name: 'CaptionTimeout',
    });
    expect(attempts).toBe(3);
  });

  it('ING-24 retries a lost caption connection up to 3 attempts total', async () => {
    let listAttempts = 0;
    const listClient = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => {
        listAttempts += 1;
        throw new TypeError('fetch failed');
      },
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), { status: 200 }),
    });
    await expect(listClient.listTracks(VIDEO_ID)).rejects.toMatchObject({
      name: 'CaptionConnection',
    });
    expect(listAttempts).toBe(3);

    let fetchAttempts = 0;
    const fetchClient = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () =>
        new Response('"INNERTUBE_API_KEY":"test-key"', { status: 200 }),
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), { status: 200 }),
      transcriptFetch: async () => {
        fetchAttempts += 1;
        throw new TypeError('fetch failed');
      },
    });
    await fetchClient.listTracks(VIDEO_ID);
    await expect(fetchClient.fetchTrack(VIDEO_ID, 'en', false)).rejects.toMatchObject(
      {
        name: 'CaptionConnection',
      },
    );
    expect(fetchAttempts).toBe(3);
  });

  it('ING-25 does not retry a blocked HTTP 429', async () => {
    let attempts = 0;
    const client = new YoutubeTranscriptPlusCaptionClient({
      videoFetch: async () => {
        attempts += 1;
        return new Response('nope', { status: 429 });
      },
      playerFetch: async () =>
        new Response(JSON.stringify(playerJson()), { status: 200 }),
    });

    await expect(client.listTracks(VIDEO_ID)).rejects.toBeInstanceOf(
      RequestBlocked,
    );
    expect(attempts).toBe(1);
  });
});

import { OEmbedMetadataClient } from './metadata.adapter';

describe('OEmbedMetadataClient', () => {
  it('ING-09 maps oEmbed title and author_name to title and channel', async () => {
    const client = new OEmbedMetadataClient(async (input) => {
      expect(String(input)).toBe(
        'https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&format=json',
      );
      return new Response(
        JSON.stringify({
          title: 'Lecture 4: Dynamic Programming',
          author_name: 'MIT OCW',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await expect(client.fetch('dQw4w9WgXcQ')).resolves.toEqual({
      title: 'Lecture 4: Dynamic Programming',
      channel: 'MIT OCW',
    });
  });

  it('ING-19 returns null when oEmbed fails', async () => {
    const client = new OEmbedMetadataClient(async () => {
      throw new Error('network down');
    });
    await expect(client.fetch('dQw4w9WgXcQ')).resolves.toBeNull();
  });
});

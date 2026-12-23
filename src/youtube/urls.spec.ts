import { InvalidVideoUrl, parseVideoId } from './urls';

const VIDEO_ID = 'dQw4w9WgXcQ';

describe('parseVideoId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com/watch?v=${VIDEO_ID}&t=42s`,
    `https://m.youtube.com/watch?feature=share&v=${VIDEO_ID}`,
    `http://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}?si=abc`,
    `https://www.youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}`,
    `https://www.youtube.com/live/${VIDEO_ID}?feature=share`,
    `  https://www.youtube.com/watch?v=${VIDEO_ID}  `,
  ])('ING-01 extracts the 11-character video id from %s', (url) => {
    expect(parseVideoId(url)).toBe(VIDEO_ID);
  });

  it('ING-01 rejects a playlist URL that has no video id', () => {
    expect(() =>
      parseVideoId('https://www.youtube.com/playlist?list=PLabc123'),
    ).toThrow(InvalidVideoUrl);
  });
});

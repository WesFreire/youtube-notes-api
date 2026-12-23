import { formatTime, renderMarkdown } from './markdown';
import type { StudyPack } from './models';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

const pack: StudyPack = {
  video_id: VIDEO_ID,
  title: 'Intro to Graphs',
  source_url: WATCH_URL,
  language_code: 'en',
  summary: 'Graphs intro.',
  takeaways: ['Use graphs.', 'Multi\nline  takeaway'],
  topics: [
    {
      title: 'Graphs',
      start: 1.36,
      explanation: 'Graphs are nodes and edges.',
      subtopics: [{ title: 'Edges', explanation: 'Edges link nodes.' }],
      definitions: [{ term: 'Node', definition: 'A vertex.' }],
      key_concepts: ['adjacency'],
      examples: ['road maps'],
    },
    {
      title: 'Trees',
      start: 75,
      explanation: 'Trees have no cycles.',
      subtopics: [],
      definitions: [],
      key_concepts: [],
      examples: [],
    },
    {
      title: 'Wrap\nup',
      start: 3725.4,
      explanation: 'Line one.\nLine two.',
      subtopics: [],
      definitions: [],
      key_concepts: [],
      examples: [],
    },
  ],
  flashcards: [],
  quizzes: [],
  model: 'test-model',
};

describe('notes markdown', () => {
  it('NOTE-07 renders the CLI Markdown layout, time format, escaped titles, and youtu.be links', () => {
    expect(renderMarkdown(pack)).toBe(
      '# Intro to Graphs\n\n' +
        `[${WATCH_URL}](${WATCH_URL})\n\n` +
        '## Summary\n\nGraphs intro.\n\n' +
        '## Key Takeaways\n\n- Use graphs.\n- Multi line takeaway\n\n' +
        `## Graphs [0:01](https://youtu.be/${VIDEO_ID}?t=1)\n\n` +
        'Graphs are nodes and edges.\n\n' +
        '### Edges\n\nEdges link nodes.\n\n' +
        '**Definitions**\n\n- **Node**: A vertex.\n\n' +
        '**Key concepts**\n\n- adjacency\n\n' +
        '**Examples**\n\n- road maps\n\n' +
        `## Trees [1:15](https://youtu.be/${VIDEO_ID}?t=75)\n\n` +
        'Trees have no cycles.\n\n' +
        `## Wrap up [1:02:05](https://youtu.be/${VIDEO_ID}?t=3725)\n\n` +
        'Line one.\nLine two.\n',
    );
  });

  it('NOTE-24 formats times below one hour as m:ss and from one hour as h:mm:ss', () => {
    expect(formatTime(1.36)).toBe('0:01');
    expect(formatTime(75)).toBe('1:15');
    expect(formatTime(3725.4)).toBe('1:02:05');
  });
});

import type { Snippet } from '../youtube/caption-client';
import type { LlmMessage, LlmReply } from '../llm/llm-client';
import type { Topic } from './models';

const TOPICS_SHAPE =
  '{"topics": [{"title": str, "start": number, "explanation": str, ' +
  '"subtopics": [{"title": str, "explanation": str}], ' +
  '"definitions": [{"term": str, "definition": str}], ' +
  '"key_concepts": [str], "examples": [str]}]}';
const SUMMARY_SHAPE = '{"summary": str, "takeaways": [str]}';

export class InvalidReply extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidReply';
  }
}

function system(shape: string, languageCode: string): LlmMessage {
  return {
    role: 'system',
    content:
      'You turn lecture transcripts into study notes. ' +
      `Reply with only JSON of this shape: ${shape}. ` +
      `Write every field in the language with code \`${languageCode}\`.`,
  };
}

export function topicsMessages(
  chunk: Snippet[],
  languageCode: string,
): LlmMessage[] {
  const lines = chunk
    .map((snippet) => `[${String(snippet.start)}] ${snippet.text}`)
    .join('\n');
  return [
    system(TOPICS_SHAPE, languageCode),
    {
      role: 'user',
      content:
        'Organize this transcript into topics. Each topic `start` must be ' +
        'copied exactly from one of the bracketed values.\n\n' +
        lines,
    },
  ];
}

export function summaryItems(topics: Topic[]): Array<{
  title: string;
  explanation: string;
}> {
  return topics.map((topic) => ({
    title: topic.title,
    explanation: topic.explanation,
  }));
}

export function summaryMessages(
  items: Array<{ title: string; explanation: string }>,
  languageCode: string,
): LlmMessage[] {
  return [
    system(SUMMARY_SHAPE, languageCode),
    {
      role: 'user',
      content:
        'Write a summary and key takeaways for these notes:\n\n' +
        JSON.stringify(items),
    },
  ];
}

export function retryMessages(
  previous: LlmMessage[],
  reply: LlmReply,
  error: string,
): LlmMessage[] {
  return [
    ...previous,
    { role: 'assistant', content: reply.content },
    {
      role: 'user',
      content: `Your reply was invalid: ${error}. Reply again with only the corrected JSON.`,
    },
  ];
}

export function parseReply<T>(
  reply: LlmReply,
  parse: (data: unknown) => T,
): T {
  if (reply.finish_reason === 'length') {
    throw new InvalidReply('the reply was cut off by the token limit');
  }
  let text = reply.content.trim();
  if (text.startsWith('```') && text.endsWith('```')) {
    text = text.slice(3, -3);
    text = text.includes('\n') ? text.split('\n').slice(1).join('\n') : '';
  }
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new InvalidReply(`the reply is not JSON: ${message}`);
  }
  try {
    return parse(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new InvalidReply(message);
  }
}

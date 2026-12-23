import type { Topic } from '../notes/models';
import { batchTopics, topicCost } from './batches';

function topic(title: string, start: number, explanation = `${title} explanation`): Topic {
  return {
    title,
    start,
    explanation,
    subtopics: [],
    definitions: [],
    key_concepts: [],
    examples: [],
  };
}

describe('batchTopics', () => {
  it('RECALL-15 keeps every topic once in pack order', () => {
    const topics = [topic('Graphs', 1.36), topic('Trees', 30.5), topic('Heaps', 61)];
    expect(batchTopics(topics, 10_000)).toEqual([topics]);
    const size = topicCost(topics[0] as Topic);
    expect(batchTopics(topics, size)).toEqual([[topics[0]], [topics[1]], [topics[2]]]);
    expect(batchTopics(topics, 2 * size + 4)).toEqual([
      [topics[0], topics[1]],
      [topics[2]],
    ]);
  });

  it('RECALL-15 keeps a single topic larger than 12000 as its own batch', () => {
    const big = topic('Big', 90, 'x'.repeat(12000));
    const rest = [topic('Graphs', 1.36), topic('Trees', 30.5)];
    const batches = batchTopics([big, ...rest]);
    expect(batches[0]).toEqual([big]);
    expect(batches.flat()).toEqual([big, ...rest]);
  });
});

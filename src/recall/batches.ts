import type { Topic } from '../notes/models';

export const RECALL_CHARS = 12000;

export function topicCost(topic: Topic): number {
  return JSON.stringify(topic).length + 2;
}

export function batchTopics(
  topics: Topic[],
  limit = RECALL_CHARS,
): Topic[][] {
  const batches: Topic[][] = [];
  let current: Topic[] = [];
  let size = 0;
  for (const topic of topics) {
    const cost = topicCost(topic);
    if (current.length > 0 && size + cost > limit) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(topic);
    size += cost;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

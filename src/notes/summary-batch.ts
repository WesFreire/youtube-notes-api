export const SUMMARY_CHARS = 12000;

export function batchItems<T>(items: T[], limit = SUMMARY_CHARS): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const item of items) {
    const cost = Buffer.byteLength(JSON.stringify(item), 'utf8') + 2;
    if (current.length >= 2 && size + cost > limit) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += cost;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

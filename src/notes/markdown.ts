import type { StudyPack } from './models';

export function formatTime(start: number): string {
  const seconds = Math.trunc(start);
  const hours = Math.trunc(seconds / 3600);
  const rest = seconds % 3600;
  const minutes = Math.trunc(rest / 60);
  const secs = rest % 60;
  if (hours) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function collapse(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ');
}

function headingTitle(text: string): string {
  return collapse(text)
    .replaceAll('\\', '\\\\')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]');
}

function listBlock(label: string, items: string[]): string[] {
  if (items.length === 0) {
    return [];
  }
  return [`**${label}**\n\n${items.map((item) => `- ${item}`).join('\n')}`];
}

export function renderMarkdown(pack: StudyPack): string {
  const blocks = [
    `# ${collapse(pack.title)}`,
    `[${pack.source_url}](${pack.source_url})`,
    `## Summary\n\n${pack.summary}`,
    `## Key Takeaways\n\n${pack.takeaways.map((item) => `- ${collapse(item)}`).join('\n')}`,
  ];
  for (const topic of pack.topics) {
    const link = `https://youtu.be/${pack.video_id}?t=${Math.trunc(topic.start)}`;
    blocks.push(
      `## ${headingTitle(topic.title)} [${formatTime(topic.start)}](${link})`,
    );
    blocks.push(topic.explanation);
    for (const sub of topic.subtopics) {
      blocks.push(`### ${collapse(sub.title)}`);
      blocks.push(sub.explanation);
    }
    blocks.push(
      ...listBlock(
        'Definitions',
        topic.definitions.map(
          (item) => `**${collapse(item.term)}**: ${collapse(item.definition)}`,
        ),
      ),
    );
    blocks.push(
      ...listBlock(
        'Key concepts',
        topic.key_concepts.map((item) => collapse(item)),
      ),
    );
    blocks.push(
      ...listBlock(
        'Examples',
        topic.examples.map((item) => collapse(item)),
      ),
    );
  }
  return `${blocks.join('\n\n')}\n`;
}

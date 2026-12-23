import { summaryMessages, topicsMessages } from './prompts';

describe('notes prompts', () => {
  it('NOTE-06 instructs the transcript language, topics JSON shape, and bracketed snippet starts', () => {
    const messages = topicsMessages(
      [{ text: 'Graphs are nodes.', start: 1.36, duration: 2 }],
      'pt-BR',
    );
    expect(messages[0]?.content).toContain('pt-BR');
    expect(messages[0]?.content).toContain(
      '{"topics": [{"title": str, "start": number, "explanation": str, "subtopics": [{"title": str, "explanation": str}], "definitions": [{"term": str, "definition": str}], "key_concepts": [str], "examples": [str]}]}',
    );
    expect(messages[1]?.content).toContain('[1.36] Graphs are nodes.');
    expect(messages[1]?.content).toContain(
      'Each topic `start` must be copied exactly from one of the bracketed values.',
    );
  });

  it('NOTE-06 summary request asks for summary and takeaways JSON from title and explanation items', () => {
    const messages = summaryMessages(
      [{ title: 'Graphs', explanation: 'Nodes and edges.' }],
      'en',
    );
    expect(messages[0]?.content).toContain('{"summary": str, "takeaways": [str]}');
    expect(messages[1]?.content).toContain('"title":"Graphs"');
    expect(messages[1]?.content).toContain('"explanation":"Nodes and edges."');
  });
});

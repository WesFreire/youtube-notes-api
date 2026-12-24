import { providerMessage } from './llm-errors';
import { OpenAICompatibleClient } from './openai.adapter';

describe('OpenAICompatibleClient', () => {
  it('NOTE-30 uses OPENAI_BASE_URL when that value is set', () => {
    const client = new OpenAICompatibleClient({
      port: 3000,
      dataDir: './data',
      model: 'test-model',
      apiKey: 'test-key',
      openaiBaseUrl: 'http://127.0.0.1:11434/v1',
      language: undefined,
      jobConcurrency: 1,
      logLevel: 'info',
      jwtSecret: 'test-jwt-secret-must-be-32chars!',
      cookiePath: '/backend',
      cookieSecure: false,
      allowedOrigins: ['http://127.0.0.1:3001'],
    });
    expect(
      (client as unknown as { client: { baseURL: string } }).client.baseURL,
    ).toContain('http://127.0.0.1:11434/v1');
  });

  it('NOTE-19 uses provider body text when JSON message is absent', () => {
    expect(
      providerMessage({
        message: '500 upstream exploded',
        error: 'upstream exploded',
      }),
    ).toBe('upstream exploded');
  });
});

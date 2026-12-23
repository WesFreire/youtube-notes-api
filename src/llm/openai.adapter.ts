import OpenAI from 'openai';
import type { AppConfig } from '../config/app-config';
import type { LlmClient, LlmMessage, LlmReply } from './llm-client';

const REQUEST_TIMEOUT_MS = 300_000;

export class OpenAICompatibleClient implements LlmClient {
  private readonly client: OpenAI;

  constructor(private readonly config: AppConfig) {
    this.client = new OpenAI({
      apiKey: config.apiKey ?? 'missing',
      baseURL: config.openaiBaseUrl,
      timeout: REQUEST_TIMEOUT_MS,
      maxRetries: 2,
    });
  }

  async complete(messages: LlmMessage[]): Promise<LlmReply> {
    const response = await this.client.chat.completions.create({
      model: this.config.model ?? '',
      messages,
    });
    const choice = response.choices[0];
    return {
      content: choice?.message?.content ?? '',
      finish_reason: choice?.finish_reason ?? '',
    };
  }
}

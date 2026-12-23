import OpenAI from 'openai';
import type { AppConfig } from '../config/app-config';
import type { LlmClient, LlmMessage, LlmReply } from './llm-client';
import {
  LlmAuthRejected,
  LlmFailed,
  LlmRateLimited,
  LlmTimeout,
  LlmUnreachable,
  providerMessage,
} from './llm-errors';

const REQUEST_TIMEOUT_MS = 300_000;

export class OpenAICompatibleClient implements LlmClient {
  private readonly client: OpenAI;

  constructor(
    private readonly config: AppConfig,
    client?: OpenAI,
  ) {
    this.client =
      client ??
      new OpenAI({
        apiKey: config.apiKey ?? 'missing',
        baseURL: config.openaiBaseUrl,
        timeout: REQUEST_TIMEOUT_MS,
        maxRetries: 2,
      });
  }

  async complete(messages: LlmMessage[]): Promise<LlmReply> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.config.model ?? '',
        messages,
      });
      const choice = response.choices[0];
      return {
        content: choice?.message?.content ?? '',
        finish_reason: choice?.finish_reason ?? '',
      };
    } catch (error) {
      if (error instanceof OpenAI.AuthenticationError) {
        throw new LlmAuthRejected();
      }
      if (error instanceof OpenAI.APIConnectionTimeoutError) {
        throw new LlmTimeout();
      }
      if (error instanceof OpenAI.APIConnectionError) {
        throw new LlmUnreachable();
      }
      if (error instanceof OpenAI.RateLimitError) {
        throw new LlmRateLimited();
      }
      if (error instanceof OpenAI.APIError) {
        throw new LlmFailed(
          providerMessage({
            message: error.message,
            error:
              error.error ??
              (typeof (error as { error?: unknown }).error === 'string'
                ? (error as { error?: unknown }).error
                : undefined),
          }),
        );
      }
      throw error;
    }
  }
}

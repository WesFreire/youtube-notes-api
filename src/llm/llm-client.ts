export const LLM_CLIENT = 'LLM_CLIENT';

export type LlmMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type LlmReply = {
  content: string;
  finish_reason: string;
};

export interface LlmClient {
  complete(messages: LlmMessage[]): Promise<LlmReply>;
}

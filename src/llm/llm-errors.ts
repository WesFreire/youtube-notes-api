export class LlmError extends Error {
  constructor(readonly mappedMessage: string) {
    super(mappedMessage);
    this.name = new.target.name;
  }
}

export class LlmAuthRejected extends LlmError {
  constructor() {
    super('The model provider rejected the API key');
  }
}

export class LlmUnreachable extends LlmError {
  constructor() {
    super('Could not reach the model provider');
  }
}

export class LlmTimeout extends LlmError {
  constructor() {
    super('The model provider timed out');
  }
}

export class LlmRateLimited extends LlmError {
  constructor() {
    super('The model provider rate-limited the request');
  }
}

export class LlmFailed extends LlmError {
  constructor(detail: string) {
    super(`The model provider returned an error: ${detail}`);
  }
}

export function providerMessage(error: {
  message?: string;
  error?: unknown;
}): string {
  let body: unknown = error.error;
  if (Array.isArray(body) && body.length > 0) {
    body = body[0];
  }
  if (body && typeof body === 'object') {
    const record = body as { error?: unknown; message?: unknown };
    const inner =
      record.error && typeof record.error === 'object'
        ? (record.error as { message?: unknown })
        : record;
    if (typeof inner.message === 'string' && inner.message.trim()) {
      return inner.message.trim();
    }
  }
  if (typeof body === 'string' && body.trim()) {
    return body.trim();
  }
  const sdk = error.message ?? 'unknown error';
  const stripped = sdk.replace(/^\d+\s+/, '').trim();
  return stripped.length > 0 ? stripped : sdk;
}

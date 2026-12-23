import type { AiInferenceResult, AiProviderId } from './ai-platform.types';
import { requestThanarahLocalEngine } from './thanarah-local-engine';
import { requestOpenAi } from './openai-inference';

interface RuntimeMessage {
  id: string;
  type: 'generate';
  input: {
    provider: AiProviderId;
    model: string;
    instructions: string;
    prompt: string;
    maxOutputTokens: number;
  };
}

interface RuntimeReply {
  id: string;
  ok: boolean;
  result?: AiInferenceResult;
  errorCode?: 'AI_PROVIDER_DISABLED' | 'AI_PROVIDER_FAILED';
}

if (typeof process.send === 'function') {
  process.on('message', (message: RuntimeMessage) => {
    void handle(message).then(
      (result) => send({ id: message.id, ok: true, result }),
      (error: unknown) =>
        send({
          id: message.id,
          ok: false,
          errorCode:
            error instanceof ProviderDisabledError ? 'AI_PROVIDER_DISABLED' : 'AI_PROVIDER_FAILED',
        }),
    );
  });
  process.send({ type: 'ready' });
}

async function handle(message: RuntimeMessage): Promise<AiInferenceResult> {
  if (!message || message.type !== 'generate' || !message.input) throw new ProviderDisabledError();
  if (message.input.provider === 'openai-compatible') {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey) throw new ProviderDisabledError();
    return requestOpenAi(
      {
        ...message.input,
        model: message.input.model || process.env.OPENAI_MODEL || 'gpt-6.1-sol',
      },
      apiKey,
    );
  }
  if (message.input.provider === 'ollama') {
    if (process.env.AI_OLLAMA_ENABLED !== 'true') throw new ProviderDisabledError();
    return requestThanarahLocalEngine(message.input);
  }
  throw new ProviderDisabledError();
}

function send(reply: RuntimeReply): void {
  if (typeof process.send === 'function') process.send(reply);
}

class ProviderDisabledError extends Error {}

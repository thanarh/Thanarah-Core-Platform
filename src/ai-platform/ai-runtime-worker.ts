import type { AiInferenceResult, AiProviderId } from './ai-platform.types';
import { requestThanarahLocalEngine } from './thanarah-local-engine';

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
    return requestOpenAi(apiKey, message.input);
  }
  if (message.input.provider === 'ollama') {
    if (process.env.AI_OLLAMA_ENABLED !== 'true') throw new ProviderDisabledError();
    return requestThanarahLocalEngine(message.input);
  }
  throw new ProviderDisabledError();
}

async function requestOpenAi(
  apiKey: string,
  input: RuntimeMessage['input'],
): Promise<AiInferenceResult> {
  const model = (input.model || process.env.OPENAI_MODEL || 'gpt-6.1-sol').trim();
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: input.instructions },
        { role: 'user', content: input.prompt },
      ],
      max_completion_tokens: Math.max(64, Math.min(2048, input.maxOutputTokens || 512)),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`OpenAI request failed (${response.status})`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('OpenAI returned empty completion');
  return {
    text,
    inputTokens: payload.usage?.prompt_tokens,
    outputTokens: payload.usage?.completion_tokens,
  };
}

function send(reply: RuntimeReply): void {
  if (typeof process.send === 'function') process.send(reply);
}

class ProviderDisabledError extends Error {}

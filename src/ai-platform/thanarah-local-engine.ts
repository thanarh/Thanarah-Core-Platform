import type { AiInferenceResult } from './ai-platform.types';

/**
 * Language/style prompt adopted from the selected Thanarah AI engine source.
 * Platform instructions are composed ahead of this profile and remain authoritative.
 */
export const THANARAH_LOCAL_ENGINE_PROMPT = `أنت مساعد ذكاء اصطناعي متقدم من ثنارة AI.
افهم العربية ولهجاتها والإنجليزية، وأجب بلغة المستخدم وبأسلوب طبيعي وواضح.
You are an advanced AI assistant by Thanarah AI. Respond naturally and helpfully.
Always match the user's language (Arabic or English).
For Arabic speakers, respond in the same dialect they use when appropriate.`;

interface ThanarahLocalInferenceInput {
  model: string;
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
}

interface OllamaChatResponse {
  message?: { content?: unknown };
  prompt_eval_count?: unknown;
  eval_count?: unknown;
}

export function buildThanarahLocalSystemPrompt(
  input: Pick<ThanarahLocalInferenceInput, 'instructions'>,
): string {
  return [
    'Authoritative Thanarah platform, tenant, permission, and assistant instructions:',
    input.instructions,
    'Thanarah AI engine language and response style:',
    THANARAH_LOCAL_ENGINE_PROMPT,
  ].join('\n\n');
}

/**
 * Local-only adapter for the source engine's Ollama /api/chat backend.
 * The destination is fixed to loopback; callers cannot select a host or URL.
 */
export async function requestThanarahLocalEngine(
  input: ThanarahLocalInferenceInput,
  fetcher: typeof fetch = fetch,
): Promise<AiInferenceResult> {
  const response = await fetcher('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: input.model,
      stream: false,
      messages: [
        { role: 'system', content: buildThanarahLocalSystemPrompt(input) },
        { role: 'user', content: input.prompt },
      ],
      options: { num_predict: input.maxOutputTokens },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('Local Thanarah engine request failed');

  const body = (await response.json()) as OllamaChatResponse;
  const text = body.message?.content;
  if (typeof text !== 'string' || text.length > 24_000) {
    throw new Error('Local Thanarah engine response invalid');
  }

  return {
    text,
    inputTokens: finiteTokenCount(body.prompt_eval_count),
    outputTokens: finiteTokenCount(body.eval_count),
  };
}

function finiteTokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000
    ? value
    : undefined;
}

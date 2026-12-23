import type { AiInferenceResult } from './ai-platform.types';

interface OpenAiInput {
  model: string;
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
}

interface OpenAiChatResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export async function requestOpenAi(
  input: OpenAiInput,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<AiInferenceResult> {
  const response = await fetcher('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      messages: [
        { role: 'system', content: input.instructions },
        { role: 'user', content: input.prompt },
      ],
      max_completion_tokens: Math.max(1, Math.min(2048, input.maxOutputTokens || 512)),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`OpenAI inference request failed (${response.status})`);

  const payload = (await response.json()) as OpenAiChatResponse;
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('OpenAI returned an empty completion');

  return {
    text,
    inputTokens: payload.usage?.prompt_tokens,
    outputTokens: payload.usage?.completion_tokens,
  };
}

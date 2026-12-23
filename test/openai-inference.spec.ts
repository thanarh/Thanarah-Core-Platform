import { describe, expect, it, vi } from 'vitest';
import { requestOpenAi } from '../src/ai-platform/openai-inference';

describe('OpenAI inference adapter', () => {
  it('sends the selected model and bounded prompt, then returns usage metadata', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Synthetic response' } }],
          usage: { prompt_tokens: 9, completion_tokens: 4 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const result = await requestOpenAi(
      {
        model: 'gpt-6.1-sol',
        instructions: 'Answer the synthetic test only.',
        prompt: '[SYNTHETIC] test question',
        maxOutputTokens: 80,
      },
      'synthetic-test-only-not-a-secret',
      fetcher,
    );

    expect(result).toEqual({
      text: 'Synthetic response',
      inputTokens: 9,
      outputTokens: 4,
    });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer synthetic-test-only-not-a-secret',
    );
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'gpt-6.1-sol',
      max_completion_tokens: 80,
    });
  });

  it('does not expose provider response details as a usable answer on failure', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('private provider detail', { status: 503 }));

    await expect(
      requestOpenAi(
        {
          model: 'gpt-6.1-sol',
          instructions: 'Synthetic only.',
          prompt: '[SYNTHETIC] fail safely',
          maxOutputTokens: 32,
        },
        'synthetic-test-only-not-a-secret',
        fetcher,
      ),
    ).rejects.toThrow('OpenAI inference request failed (503)');
  });
});

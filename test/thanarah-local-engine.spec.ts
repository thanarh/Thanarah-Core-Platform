import { describe, expect, it, vi } from 'vitest';
import {
  buildThanarahLocalSystemPrompt,
  requestThanarahLocalEngine,
  THANARAH_LOCAL_ENGINE_PROMPT,
} from '../src/ai-platform/thanarah-local-engine';

describe('Thanarah local AI engine adapter', () => {
  it('keeps platform instructions authoritative and adds the source language profile', () => {
    const prompt = buildThanarahLocalSystemPrompt({
      instructions: 'Use only this tenant approved knowledge.',
    });

    expect(prompt.indexOf('Use only this tenant approved knowledge.')).toBeLessThan(
      prompt.indexOf(THANARAH_LOCAL_ENGINE_PROMPT),
    );
    expect(prompt).toContain('Always match the user');
  });

  it('sends bounded inference to loopback only and returns sanitized token counts', async () => {
    const fetcher: typeof fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            message: { content: 'Synthetic response' },
            prompt_eval_count: 12,
            eval_count: 7,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    ) as never;

    const result = await requestThanarahLocalEngine(
      {
        model: 'local-test-model',
        instructions: 'Use synthetic clinic hours only.',
        prompt: '[SYNTHETIC] When does the clinic open?',
        maxOutputTokens: 48,
      },
      fetcher,
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, request] = vi.mocked(fetcher).mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:11434/api/chat');
    expect(request?.redirect).toBe('error');
    const body = JSON.parse(String(request?.body)) as {
      model: string;
      options: { num_predict: number };
      messages: Array<{ role: string; content: string }>;
    };
    expect(body).toMatchObject({
      model: 'local-test-model',
      options: { num_predict: 48 },
    });
    expect(body.messages[0]).toMatchObject({
      role: 'system',
      content: expect.stringContaining('Use synthetic clinic hours only.'),
    });
    expect(body.messages[1]).toEqual({
      role: 'user',
      content: '[SYNTHETIC] When does the clinic open?',
    });
    expect(result).toEqual({
      text: 'Synthetic response',
      inputTokens: 12,
      outputTokens: 7,
    });
  });

  it('fails closed on unavailable engines and oversized or malformed output', async () => {
    const input = {
      model: 'local-test-model',
      instructions: 'Synthetic only.',
      prompt: '[SYNTHETIC] test',
      maxOutputTokens: 16,
    };
    const unavailable: typeof fetch = vi.fn(async () => new Response('', { status: 503 })) as never;
    const oversized: typeof fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: { content: 'x'.repeat(24_001) } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    ) as never;

    await expect(requestThanarahLocalEngine(input, unavailable)).rejects.toThrow(
      'Local Thanarah engine request failed',
    );
    await expect(requestThanarahLocalEngine(input, oversized)).rejects.toThrow(
      'Local Thanarah engine response invalid',
    );
  });
});

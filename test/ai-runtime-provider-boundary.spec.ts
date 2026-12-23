import { describe, expect, it } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { AiRuntimeClient } from '../src/ai-platform/ai-runtime.client';
import { AiProviderUnavailableError } from '../src/ai-platform/ai-platform.errors';

describe('AI runtime provider boundary', () => {
  it('rejects OpenAI before starting a worker when its secret is missing', async () => {
    const client = new AiRuntimeClient({
      openaiApiKey: '',
      openaiModel: 'synthetic-model',
      aiOllamaEnabled: false,
    } as ConfigService);

    await expect(
      client.generate({
        provider: 'openai-compatible',
        model: 'synthetic-model',
        instructions: 'Synthetic only',
        prompt: '[SYNTHETIC] do not call a hosted model',
        maxOutputTokens: 16,
      }),
    ).rejects.toBeInstanceOf(AiProviderUnavailableError);
  });
});

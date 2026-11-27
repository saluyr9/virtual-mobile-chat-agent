/**
 * @file real-anthropic.test.ts
 * Real live Anthropic API integration test.
 * Clearly separated from offline mock tests:
 * Only executes if ANTHROPIC_API_KEY environment variable is configured.
 */

import { AnthropicProvider } from '../../src/providers/AnthropicProvider.ts';

export async function runRealAnthropicTests(): Promise<{
  name: string;
  passed: boolean;
  skipped?: boolean;
  skipReason?: string;
  error?: string;
}[]> {
  const apiKey =
    (typeof process !== 'undefined' && process.env?.ANTHROPIC_API_KEY) || '';

  if (!apiKey || apiKey.length < 10) {
    return [
      {
        name: 'Anthropic Live API: Real Claude completion and token accounting',
        passed: true,
        skipped: true,
        skipReason:
          'SKIPPED: ANTHROPIC_API_KEY is not set in environment. Set ANTHROPIC_API_KEY to execute live test against real Anthropic endpoints.',
      },
    ];
  }

  try {
    const provider = new AnthropicProvider({
      apiKey,
      defaultModel: 'claude-3-5-haiku-20241022', // Use fast haiku for test
    });

    const response = await provider.completeChat([
      { role: 'user', content: 'Reply with ONLY the word "READY"' },
    ]);

    if (!response.rawText.includes('READY')) {
      throw new Error(`Unexpected live model response: ${response.rawText}`);
    }

    if (response.usage.inputTokens <= 0 || response.usage.outputTokens <= 0) {
      throw new Error(`Token counts were not returned: ${JSON.stringify(response.usage)}`);
    }

    return [
      {
        name: 'Anthropic Live API: Real Claude completion and token accounting',
        passed: true,
      },
    ];
  } catch (err: any) {
    return [
      {
        name: 'Anthropic Live API: Real Claude completion and token accounting',
        passed: false,
        error: err.message,
      },
    ];
  }
}

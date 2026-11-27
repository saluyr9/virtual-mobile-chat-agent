/**
 * @file ai-provider.test.ts
 * Unit tests for AIProvider abstraction, MockAIProvider, retry handling, and AnthropicProvider.
 */

import { MockAIProvider } from '../../src/providers/MockAIProvider.ts';
import { AnthropicProvider } from '../../src/providers/AnthropicProvider.ts';

export async function runAIProviderTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  // Test 1: Mock provider returns queued responses and tracks tokens
  try {
    const mock = new MockAIProvider();
    mock.queueResponse({
      thought: 'Testing mock completion',
      taskCompleted: true,
      isBlocked: false,
    });
    mock.setSimulatedTokens(200, 100);

    const res = await mock.completeChat([{ role: 'user', content: 'hello' }]);
    if (!res.rawText.includes('Testing mock completion')) {
      throw new Error(`Unexpected mock output: ${res.rawText}`);
    }
    if (res.usage.inputTokens !== 200 || res.usage.outputTokens !== 100) {
      throw new Error(`Unexpected token tracking: ${JSON.stringify(res.usage)}`);
    }

    const cumulative = mock.getCumulativeUsage();
    if (cumulative.totalTokens !== 300 || cumulative.aiCallsCount !== 1) {
      throw new Error(`Cumulative token tracking error: ${JSON.stringify(cumulative)}`);
    }

    results.push({ name: 'AIProvider: Mock completes chat and tracks token usage', passed: true });
  } catch (err: any) {
    results.push({ name: 'AIProvider: Mock completes chat and tracks token usage', passed: false, error: err.message });
  }

  // Test 2: AnthropicProvider configuration validation
  try {
    const unconfigured = new AnthropicProvider({ apiKey: '' });
    if (unconfigured.isConfigured()) {
      throw new Error('Expected isConfigured to be false for empty API key');
    }

    let caughtError = false;
    try {
      await unconfigured.completeChat([{ role: 'user', content: 'test' }]);
    } catch (e: any) {
      caughtError = true;
      if (!e.message.includes('Anthropic API key is not configured')) {
        throw new Error(`Unexpected error message: ${e.message}`);
      }
    }
    if (!caughtError) throw new Error('Expected unconfigured call to throw 401 AIProviderError');

    const configured = new AnthropicProvider({ apiKey: 'sk-ant-test-key-mock-1234567890' });
    if (!configured.isConfigured()) {
      throw new Error('Expected isConfigured to be true for valid key string');
    }
    if (configured.getDefaultModel() !== 'claude-3-5-sonnet-20241022') {
      throw new Error(`Unexpected default model: ${configured.getDefaultModel()}`);
    }

    results.push({ name: 'AnthropicProvider: Validates API key configuration and defaults safely', passed: true });
  } catch (err: any) {
    results.push({ name: 'AnthropicProvider: Validates API key configuration and defaults safely', passed: false, error: err.message });
  }

  return results;
}

/**
 * @file AIProvider.ts
 * Abstract base class and standard error hierarchy for AI providers.
 */

import {
  AIProvider,
  AIProviderResponse,
  ChatMessage,
  ProviderRequestOptions,
  TokenUsage,
} from '../types/provider.ts';

export class AIProviderError extends Error {
  public readonly isRetryable: boolean;
  public readonly statusCode?: number;

  constructor(message: string, isRetryable = false, statusCode?: number) {
    super(message);
    this.name = 'AIProviderError';
    this.isRetryable = isRetryable;
    this.statusCode = statusCode;
  }
}

export class RateLimitError extends AIProviderError {
  constructor(message = 'Rate limit reached on AI Provider') {
    super(message, true, 429);
    this.name = 'RateLimitError';
  }
}

export class AIProviderTimeoutError extends AIProviderError {
  constructor(message = 'AI Provider request timed out') {
    super(message, true, 408);
    this.name = 'AIProviderTimeoutError';
  }
}

export abstract class BaseAIProvider implements AIProvider {
  protected totalUsage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    aiCallsCount: 0,
    estimatedCostUSD: 0,
  };

  abstract getProviderName(): string;
  abstract getDefaultModel(): string;
  abstract isConfigured(): boolean;
  abstract hasVisionSupport(model?: string): boolean;
  abstract completeChat(
    messages: ChatMessage[],
    options?: ProviderRequestOptions
  ): Promise<AIProviderResponse>;

  /**
   * Helper to execute with exponential backoff retries.
   */
  protected async withRetry<T>(
    operation: () => Promise<T>,
    maxRetries = 3,
    initialDelayMs = 1000
  ): Promise<T> {
    let attempt = 0;
    let delay = initialDelayMs;

    while (attempt <= maxRetries) {
      try {
        return await operation();
      } catch (err: unknown) {
        attempt++;
        const isRetryable =
          err instanceof AIProviderError ? err.isRetryable : false;

        if (attempt > maxRetries || !isRetryable) {
          throw err;
        }

        // Exponential backoff with jitter
        const jitter = Math.random() * 200;
        await new Promise((res) => setTimeout(res, delay + jitter));
        delay *= 2;
      }
    }

    throw new Error('Unreachable retry loop exit');
  }

  /**
   * Helper to track token usage cumulatively.
   */
  protected trackTokens(inputTokens: number, outputTokens: number): void {
    this.totalUsage.inputTokens += inputTokens;
    this.totalUsage.outputTokens += outputTokens;
    this.totalUsage.totalTokens += inputTokens + outputTokens;
    this.totalUsage.aiCallsCount += 1;
  }

  public getCumulativeUsage(): TokenUsage {
    return { ...this.totalUsage };
  }

  /**
   * Generates a structured JSON plan, attempting native JSON parsing
   * or markdown fence extraction.
   */
  public async generateStructuredPlan<T>(
    messages: ChatMessage[],
    schemaDescription: string,
    options?: ProviderRequestOptions
  ): Promise<{ data: T; usage: TokenUsage }> {
    const systemPromptWithSchema = [
      options?.systemPrompt || '',
      'CRITICAL: You must output ONLY valid, parseable JSON conforming to the requested schema.',
      'Do not include explanatory conversational text outside the JSON object.',
      'Provide concise action rationales and structured results directly.',
      'SCHEMA DESCRIPTION:',
      schemaDescription,
    ].join('\n\n');

    const response = await this.completeChat(messages, {
      ...options,
      systemPrompt: systemPromptWithSchema,
    });

    const parsed = this.extractJson<T>(response.rawText);
    return {
      data: parsed,
      usage: {
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        totalTokens: response.usage.inputTokens + response.usage.outputTokens,
        aiCallsCount: 1,
      },
    };
  }

  /**
   * Robust JSON extractor that handles raw JSON, markdown ```json code blocks,
   * and leading/trailing whitespace.
   */
  protected extractJson<T>(rawText: string): T {
    let text = rawText.trim();

    // Remove markdown code fences if present
    const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      text = codeBlockMatch[1].trim();
    }

    // Try finding the outermost JSON object or array
    const firstBrace = text.indexOf('{');
    const firstBracket = text.indexOf('[');
    let startIdx = -1;

    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      startIdx = firstBrace;
      const lastBrace = text.lastIndexOf('}');
      if (lastBrace > startIdx) {
        text = text.substring(startIdx, lastBrace + 1);
      }
    } else if (firstBracket !== -1) {
      startIdx = firstBracket;
      const lastBracket = text.lastIndexOf(']');
      if (lastBracket > startIdx) {
        text = text.substring(startIdx, lastBracket + 1);
      }
    }

    try {
      return JSON.parse(text) as T;
    } catch (err: unknown) {
      throw new Error(
        `Failed to parse model output as valid JSON: ${
          err instanceof Error ? err.message : String(err)
        }\nRaw text was:\n${rawText.slice(0, 500)}`
      );
    }
  }
}

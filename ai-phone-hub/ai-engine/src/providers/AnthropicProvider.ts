/**
 * @file AnthropicProvider.ts
 * Real Anthropic Claude API provider implementation.
 * Supports Claude 3.5 Sonnet, Claude 3.7 Sonnet, Claude 3.5 Haiku,
 * multimodal vision screenshot inputs, secure API key handling,
 * exponential retries, rate limit handling, and token accounting.
 */

import Anthropic from '@anthropic-ai/sdk';
import {
  BaseAIProvider,
  AIProviderError,
  RateLimitError,
  AIProviderTimeoutError,
} from './AIProvider.ts';
import {
  ChatMessage,
  ProviderRequestOptions,
  AIProviderResponse,
  MessageContentBlock,
} from '../types/provider.ts';

export interface AnthropicConfig {
  apiKey?: string;
  defaultModel?: string;
  maxRetries?: number;
  timeoutMs?: number;
}

const VISION_CAPABLE_MODELS = [
  'claude-3-5-sonnet',
  'claude-3-7-sonnet',
  'claude-3-5-haiku',
  'claude-3-opus',
  'claude-3-haiku',
  'claude-sonnet-5-5',
];

export class AnthropicProvider extends BaseAIProvider {
  private client: Anthropic | null = null;
  private apiKey: string;
  private defaultModel: string;
  private timeoutMs: number;
  private maxRetries: number;

  constructor(config: AnthropicConfig = {}) {
    super();
    this.apiKey =
      config.apiKey ||
      (typeof process !== 'undefined' && process.env?.ANTHROPIC_API_KEY) ||
      '';
    this.defaultModel = config.defaultModel || 'claude-3-5-sonnet-20241022';
    this.timeoutMs = config.timeoutMs || 30_000;
    this.maxRetries = config.maxRetries || 3;

    if (this.apiKey) {
      this.client = new Anthropic({
        apiKey: this.apiKey,
      });
    }
  }

  public getProviderName(): string {
    return 'Anthropic Claude';
  }

  public getDefaultModel(): string {
    return this.defaultModel;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.length > 5);
  }

  /**
   * Checks if model has vision capabilities.
   */
  public hasVisionSupport(model?: string): boolean {
    const targetModel = (model || this.defaultModel).toLowerCase();
    return VISION_CAPABLE_MODELS.some((m) => targetModel.includes(m));
  }

  public setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
    this.client = new Anthropic({
      apiKey: this.apiKey,
    });
  }

  /**
   * Executes a chat completion request to Anthropic's Messages API.
   * Supports multimodal image content blocks for visual screen understanding.
   */
  public async completeChat(
    messages: ChatMessage[],
    options: ProviderRequestOptions = {}
  ): Promise<AIProviderResponse> {
    if (!this.client || !this.apiKey) {
      throw new AIProviderError(
        'Anthropic API key is not configured. Please set ANTHROPIC_API_KEY environment variable on the server.',
        false,
        401
      );
    }

    const model = options.model || this.defaultModel;
    const maxTokens = options.maxTokens || 2048;
    const systemPrompt = options.systemPrompt;
    const supportsVision = this.hasVisionSupport(model);

    // Format messages for Anthropic SDK
    const anthropicMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (typeof m.content === 'string') {
          return {
            role: m.role as 'user' | 'assistant',
            content: m.content,
          };
        }

        // Multimodal content blocks: filter image blocks if model does not support vision
        const contentBlocks: any[] = [];
        for (const block of m.content) {
          if (block.type === 'text') {
            contentBlocks.push({ type: 'text', text: block.text });
          } else if (block.type === 'image') {
            if (supportsVision) {
              contentBlocks.push({
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: block.source.media_type,
                  data: block.source.data,
                },
              });
            } else {
              // Graceful downgrade: inform model that visual screenshot was present but omitted
              contentBlocks.push({
                type: 'text',
                text: '[Visual screenshot omitted: Selected model does not support multimodal vision inputs]',
              });
            }
          }
        }

        return {
          role: m.role as 'user' | 'assistant',
          content: contentBlocks,
        };
      });

    const startTime = Date.now();

    return await this.withRetry(
      async () => {
        try {
          const timeoutController = new AbortController();
          const timeoutId = setTimeout(() => {
            timeoutController.abort();
          }, options.timeoutMs || this.timeoutMs);

          if (options.abortSignal) {
            options.abortSignal.addEventListener('abort', () => {
              timeoutController.abort();
            });
          }

          const response = await this.client!.messages.create(
            {
              model,
              max_tokens: maxTokens,
              system: systemPrompt,
              messages: anthropicMessages,
              temperature: options.temperature ?? 0.1,
            } as any,
            {
              signal: timeoutController.signal,
            }
          );

          clearTimeout(timeoutId);

          const latencyMs = Date.now() - startTime;
          const inputTokens = response.usage.input_tokens || 0;
          const outputTokens = response.usage.output_tokens || 0;

          this.trackTokens(inputTokens, outputTokens);

          let rawText = '';
          for (const block of response.content) {
            if (block.type === 'text') {
              rawText += block.text;
            }
          }

          return {
            rawText,
            usage: {
              inputTokens,
              outputTokens,
            },
            model,
            latencyMs,
          };
        } catch (err: unknown) {
          const error = err as { status?: number; message?: string; name?: string };

          if (error.name === 'AbortError' || error.message?.includes('aborted')) {
            throw new AIProviderTimeoutError(
              `Anthropic request timed out after ${options.timeoutMs || this.timeoutMs}ms`
            );
          }

          if (error.status === 429) {
            throw new RateLimitError('Anthropic API rate limit exceeded.');
          }

          if (error.status && error.status >= 500) {
            throw new AIProviderError(
              `Anthropic Server Error (${error.status}): ${error.message}`,
              true,
              error.status
            );
          }

          throw new AIProviderError(
            `Anthropic API Error: ${error.message || String(err)}`,
            false,
            error.status
          );
        }
      },
      this.maxRetries,
      1000
    );
  }
}

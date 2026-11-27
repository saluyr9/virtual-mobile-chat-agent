/**
 * @file provider.ts
 * AI Provider interfaces and token tracking data models.
 * Supports text and vision-capable multimodal inputs (base64 screenshots).
 */

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  aiCallsCount: number;
  estimatedCostUSD?: number;
}

export interface ProviderRequestOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  systemPrompt?: string;
}

export type MessageContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      source: {
        type: 'base64';
        media_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
        data: string;
      };
    };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | MessageContentBlock[];
}

export interface AIProviderResponse {
  rawText: string;
  parsedJson?: unknown;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  model: string;
  latencyMs: number;
}

export interface AIProvider {
  getProviderName(): string;
  getDefaultModel(): string;
  isConfigured(): boolean;
  hasVisionSupport(model?: string): boolean;
  completeChat(messages: ChatMessage[], options?: ProviderRequestOptions): Promise<AIProviderResponse>;
  generateStructuredPlan<T>(
    messages: ChatMessage[],
    schemaDescription: string,
    options?: ProviderRequestOptions
  ): Promise<{ data: T; usage: TokenUsage }>;
}

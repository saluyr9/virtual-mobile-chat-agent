/**
 * @file MockAIProvider.ts
 * Deterministic AI Provider mock for automated unit testing and offline development.
 * Allows simulating plans, multi-turn agent responses, error injections, vision flags, and token counts.
 */

import { BaseAIProvider } from './AIProvider.ts';
import {
  ChatMessage,
  ProviderRequestOptions,
  AIProviderResponse,
} from '../types/provider.ts';

export class MockAIProvider extends BaseAIProvider {
  private cannedResponses: string[] = [];
  private currentResponseIndex = 0;
  private shouldFailWithRateLimit = false;
  private shouldTimeout = false;
  private simulatedInputTokens = 150;
  private simulatedOutputTokens = 80;
  private visionSupported = true;

  constructor(initialResponses: string[] = []) {
    super();
    this.cannedResponses = [...initialResponses];
  }

  public getProviderName(): string {
    return 'Mock AI Provider (Test Suite)';
  }

  public getDefaultModel(): string {
    return 'mock-claude-3-5-sonnet';
  }

  public isConfigured(): boolean {
    return true;
  }

  public hasVisionSupport(model?: string): boolean {
    return this.visionSupported;
  }

  public setVisionSupport(supported: boolean): void {
    this.visionSupported = supported;
  }

  public queueResponse(responseJsonOrText: string | object): void {
    const text =
      typeof responseJsonOrText === 'string'
        ? responseJsonOrText
        : JSON.stringify(responseJsonOrText, null, 2);
    this.cannedResponses.push(text);
  }

  public setFailWithRateLimit(fail: boolean): void {
    this.shouldFailWithRateLimit = fail;
  }

  public setTimeout(timeout: boolean): void {
    this.shouldTimeout = timeout;
  }

  public setSimulatedTokens(inTokens: number, outTokens: number): void {
    this.simulatedInputTokens = inTokens;
    this.simulatedOutputTokens = outTokens;
  }

  public async completeChat(
    messages: ChatMessage[],
    options?: ProviderRequestOptions
  ): Promise<AIProviderResponse> {
    if (this.shouldTimeout) {
      throw new Error('AI Provider request timed out');
    }

    if (this.shouldFailWithRateLimit) {
      throw new Error('Rate limit reached on AI Provider');
    }

    let responseText = '';
    if (this.currentResponseIndex < this.cannedResponses.length) {
      responseText = this.cannedResponses[this.currentResponseIndex++];
    } else {
      // Intelligent fallback mock response
      const lastMsg = messages[messages.length - 1]?.content || '';
      const promptStr = typeof lastMsg === 'string' ? lastMsg : JSON.stringify(lastMsg);

      if (promptStr.includes('YouTube') || promptStr.includes('youtube')) {
        responseText = JSON.stringify({
          planId: 'plan_fast_mock_yt',
          taskGoal: 'Open YouTube and search',
          mode: 'fast',
          estimatedSteps: 2,
          actions: [
            {
              id: 'act_1',
              type: 'launch_app',
              params: { packageName: 'com.google.android.youtube' },
              description: 'Launch YouTube app',
              rationale: 'Open YouTube to begin searching for video content',
              expectedResult: {
                type: 'app_opened',
                target: 'com.google.android.youtube',
                description: 'YouTube is opened',
              },
            },
          ],
        });
      } else {
        responseText = JSON.stringify({
          rationale: 'Observed device state; goal requirements are met.',
          taskCompleted: true,
          isBlocked: false,
          goalAchievedProof: 'Target state reached.',
          progressPercentage: 100,
        });
      }
    }

    this.trackTokens(this.simulatedInputTokens, this.simulatedOutputTokens);

    return {
      rawText: responseText,
      usage: {
        inputTokens: this.simulatedInputTokens,
        outputTokens: this.simulatedOutputTokens,
      },
      model: this.getDefaultModel(),
      latencyMs: 15,
    };
  }

  public reset(): void {
    this.cannedResponses = [];
    this.currentResponseIndex = 0;
    this.shouldFailWithRateLimit = false;
    this.shouldTimeout = false;
  }
}

/**
 * @file ResourceManager.ts
 * Manages token usage, step limits, AI call budgets, execution timeouts,
 * and rate limiting for task executions.
 */

import { ResourceLimits, DEFAULT_RESOURCE_LIMITS } from '../types/engine.ts';
import { TokenUsage } from '../types/provider.ts';

export class BudgetExceededError extends Error {
  public readonly resourceType: 'TOKENS' | 'AI_CALLS' | 'STEPS' | 'TIMEOUT';
  public readonly current: number;
  public readonly limit: number;

  constructor(
    resourceType: 'TOKENS' | 'AI_CALLS' | 'STEPS' | 'TIMEOUT',
    current: number,
    limit: number,
    message?: string
  ) {
    super(
      message ||
        `Resource budget exceeded for ${resourceType}: used ${current}, limit is ${limit}`
    );
    this.name = 'BudgetExceededError';
    this.resourceType = resourceType;
    this.current = current;
    this.limit = limit;
  }
}

export class ResourceManager {
  private limits: ResourceLimits;
  private currentUsage: TokenUsage;
  private currentSteps: number = 0;
  private taskStartTime: number = 0;
  private isRunning: boolean = false;

  constructor(customLimits?: Partial<ResourceLimits>) {
    this.limits = {
      ...DEFAULT_RESOURCE_LIMITS,
      ...(customLimits || {}),
    };
    this.currentUsage = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      aiCallsCount: 0,
      estimatedCostUSD: 0,
    };
  }

  /**
   * Resets and starts tracking for a new task.
   */
  public startTask(): void {
    this.currentUsage = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      aiCallsCount: 0,
      estimatedCostUSD: 0,
    };
    this.currentSteps = 0;
    this.taskStartTime = Date.now();
    this.isRunning = true;
  }

  /**
   * Records AI token usage and enforces call/token limits.
   */
  public recordAiCall(inputTokens: number, outputTokens: number, model?: string): void {
    this.checkTimeout();

    const callTotal = inputTokens + outputTokens;
    this.currentUsage.inputTokens += inputTokens;
    this.currentUsage.outputTokens += outputTokens;
    this.currentUsage.totalTokens += callTotal;
    this.currentUsage.aiCallsCount += 1;

    // Approximate cost calculation based on typical Claude 3.5 Sonnet pricing ($3/M in, $15/M out)
    const inCost = (inputTokens / 1_000_000) * 3.0;
    const outCost = (outputTokens / 1_000_000) * 15.0;
    this.currentUsage.estimatedCostUSD =
      (this.currentUsage.estimatedCostUSD || 0) + inCost + outCost;

    // Check limits
    if (this.currentUsage.aiCallsCount > this.limits.maxAiCallsPerTask) {
      throw new BudgetExceededError(
        'AI_CALLS',
        this.currentUsage.aiCallsCount,
        this.limits.maxAiCallsPerTask,
        `Exceeded maximum AI calls per task limit (${this.limits.maxAiCallsPerTask}). Halting execution.`
      );
    }

    if (this.currentUsage.totalTokens > this.limits.tokenBudgetPerTask) {
      throw new BudgetExceededError(
        'TOKENS',
        this.currentUsage.totalTokens,
        this.limits.tokenBudgetPerTask,
        `Exceeded token budget (${this.limits.tokenBudgetPerTask} tokens). Halting execution to prevent unbounded cost.`
      );
    }
  }

  /**
   * Records an execution step and enforces step limits.
   */
  public recordStep(): void {
    this.checkTimeout();
    this.currentSteps += 1;

    if (this.currentSteps > this.limits.maxAgentSteps) {
      throw new BudgetExceededError(
        'STEPS',
        this.currentSteps,
        this.limits.maxAgentSteps,
        `Exceeded maximum allowed agent steps (${this.limits.maxAgentSteps}). Halting task to prevent infinite execution loop.`
      );
    }
  }

  /**
   * Checks if total task execution time has elapsed.
   */
  public checkTimeout(): void {
    if (!this.isRunning || this.taskStartTime === 0) return;
    const elapsed = Date.now() - this.taskStartTime;
    if (elapsed > this.limits.totalTaskTimeoutMs) {
      throw new BudgetExceededError(
        'TIMEOUT',
        elapsed,
        this.limits.totalTaskTimeoutMs,
        `Task timed out after ${elapsed}ms (Limit: ${this.limits.totalTaskTimeoutMs}ms).`
      );
    }
  }

  /**
   * Returns current resource consumption metrics.
   */
  public getMetrics(): {
    usage: TokenUsage;
    stepsTaken: number;
    elapsedMs: number;
    remainingCalls: number;
    remainingTokens: number;
    remainingSteps: number;
    limits: ResourceLimits;
  } {
    const elapsedMs = this.isRunning ? Date.now() - this.taskStartTime : 0;
    return {
      usage: { ...this.currentUsage },
      stepsTaken: this.currentSteps,
      elapsedMs,
      remainingCalls: Math.max(0, this.limits.maxAiCallsPerTask - this.currentUsage.aiCallsCount),
      remainingTokens: Math.max(0, this.limits.tokenBudgetPerTask - this.currentUsage.totalTokens),
      remainingSteps: Math.max(0, this.limits.maxAgentSteps - this.currentSteps),
      limits: { ...this.limits },
    };
  }

  public getUsage(): TokenUsage {
    return { ...this.currentUsage };
  }

  public getLimits(): ResourceLimits {
    return { ...this.limits };
  }

  public stop(): void {
    this.isRunning = false;
  }
}

/**
 * @file CommandInterpreter.ts
 * Unified Natural Language Understanding & Execution Coordinator.
 * Intelligently classifies tasks into Fast Mode vs Agent Mode,
 * preserves follow-up context across turns via PersistentMemoryStore,
 * and dispatches executions with tenant and device isolation.
 */

import { FastModeEngine } from '../modes/FastModeEngine.ts';
import { AgentModeEngine, AgentTaskReport } from '../modes/AgentModeEngine.ts';
import { ExecutionEngine, ExecutionOptions } from '../execution/ExecutionEngine.ts';
import { AIProvider } from '../types/provider.ts';
import { DeviceAdapterInterface } from '../types/device.ts';
import { SecurityGuard } from '../security/SecurityGuard.ts';
import { ResourceManager } from '../resources/ResourceManager.ts';
import { ActionPlan } from '../types/actions.ts';
import { ActionResult } from '../types/verification.ts';
import { PersistentMemoryStore } from '../memory/PersistentMemoryStore.ts';

export type EngineModePreference = 'auto' | 'fast' | 'agent';

export interface CommandExecutionResult {
  taskId: string;
  instruction: string;
  modeUsed: 'fast' | 'agent';
  success: boolean;
  summary: string;
  plan?: ActionPlan;
  results: ActionResult[];
  agentReport?: AgentTaskReport;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    aiCalls: number;
  };
  durationMs: number;
  tenantId?: string;
  deviceId?: string;
}

export class CommandInterpreter {
  private fastEngine: FastModeEngine;
  private agentEngine: AgentModeEngine;
  private executionEngine: ExecutionEngine;
  private resourceManager: ResourceManager;
  private securityGuard: SecurityGuard;
  private memoryStore: PersistentMemoryStore;

  constructor(
    aiProvider: AIProvider,
    device: DeviceAdapterInterface,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager,
    memoryStore?: PersistentMemoryStore
  ) {
    this.resourceManager = resourceManager || new ResourceManager();
    this.securityGuard = securityGuard || new SecurityGuard();
    this.memoryStore = memoryStore || new PersistentMemoryStore();
    this.executionEngine = new ExecutionEngine(
      device,
      this.securityGuard,
      this.resourceManager
    );
    this.fastEngine = new FastModeEngine(
      aiProvider,
      this.executionEngine,
      this.resourceManager
    );
    this.agentEngine = new AgentModeEngine(
      aiProvider,
      device,
      this.executionEngine,
      this.securityGuard,
      this.resourceManager
    );
  }

  /**
   * Evaluates instruction complexity and decides whether to use Fast Mode or Agent Mode.
   */
  public classifyMode(instruction: string): 'fast' | 'agent' {
    const text = instruction.toLowerCase().trim();

    // 1. Direct deterministic match in FastModeEngine is always Fast Mode
    if (this.fastEngine.matchDeterministicPlan(instruction)) {
      return 'fast';
    }

    // 2. Simple single actions (Open X, Close X, press key, wait)
    if (
      /^(?:open|launch|start|close|quit|stop|press|hit|click|tap)\s+[a-z0-9_\s\.\-]+$/i.test(text) &&
      !text.includes(' and ') &&
      !text.includes(' then ')
    ) {
      return 'fast';
    }

    // 3. Multi-action sequence ("Open YouTube and search for jazz, then click first video") -> Agent Mode
    if (
      text.includes(' and ') ||
      text.includes(' then ') ||
      text.includes(' after ') ||
      text.includes('navigate') ||
      text.includes('verify') ||
      text.includes('find') ||
      text.includes('scroll') ||
      text.includes('search for')
    ) {
      return 'agent';
    }

    // Default to fast mode for short commands (under 5 words), agent mode for longer
    const words = text.split(/\s+/).length;
    return words <= 4 ? 'fast' : 'agent';
  }

  /**
   * Interprets and executes user instruction with context awareness.
   */
  public async executeCommand(
    instruction: string,
    options: ExecutionOptions & { mode?: EngineModePreference } = {}
  ): Promise<CommandExecutionResult> {
    const startTime = Date.now();
    this.resourceManager.startTask();

    // Determine mode
    const preference = options.mode || 'auto';
    const modeToUse: 'fast' | 'agent' =
      preference === 'auto' ? this.classifyMode(instruction) : preference;

    // Build context from persistent memory store
    const contextStr = this.memoryStore.formatContextForPrompt(3, options.tenantId);

    let result: CommandExecutionResult;

    if (modeToUse === 'fast') {
      const fastResult = await this.fastEngine.executeFastCommand(instruction, options);
      const metrics = this.resourceManager.getMetrics();
      const success = fastResult.completed;

      result = {
        taskId: fastResult.plan.planId,
        instruction,
        modeUsed: 'fast',
        success,
        summary: success
          ? `Fast Mode completed: ${fastResult.results.length} actions executed.`
          : `Fast Mode stopped: ${fastResult.stopReason || 'Action failed'}`,
        plan: fastResult.plan,
        results: fastResult.results,
        usage: {
          inputTokens: metrics.usage.inputTokens,
          outputTokens: metrics.usage.outputTokens,
          totalTokens: metrics.usage.totalTokens,
          aiCalls: metrics.usage.aiCallsCount,
        },
        durationMs: Date.now() - startTime,
        tenantId: options.tenantId,
        deviceId: options.deviceId,
      };
    } else {
      const agentReport = await this.agentEngine.runAutonomousTask(
        instruction,
        contextStr,
        options
      );

      result = {
        taskId: agentReport.taskId,
        instruction,
        modeUsed: 'agent',
        success: agentReport.completed,
        summary: agentReport.completed
          ? `Agent Mode completed in ${agentReport.totalSteps} steps: ${agentReport.finalObservationSummary}`
          : `Agent Mode ${agentReport.blocked ? 'blocked' : 'failed'}: ${
              agentReport.blockReason || agentReport.finalObservationSummary
            }`,
        results: agentReport.actionHistory,
        agentReport,
        usage: agentReport.tokenUsage,
        durationMs: Date.now() - startTime,
        tenantId: options.tenantId,
        deviceId: options.deviceId,
      };
    }

    this.resourceManager.stop();

    // Persist to disk memory store so context survives restarts
    this.memoryStore.recordTask({
      taskId: result.taskId,
      instruction,
      mode: modeToUse,
      success: result.success,
      timestamp: Date.now(),
      summary: result.summary,
      actionsCount: result.results.length,
      tokensUsed: result.usage.totalTokens,
      tenantId: options.tenantId,
      deviceId: options.deviceId,
    });

    return result;
  }

  /**
   * Returns persistent memory store.
   */
  public getMemoryStore(): PersistentMemoryStore {
    return this.memoryStore;
  }

  public getHistory() {
    return this.memoryStore.getRecentTasks(50);
  }

  public clearHistory(): void {
    this.memoryStore.clear();
  }
}

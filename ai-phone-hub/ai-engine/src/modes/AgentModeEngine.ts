/**
 * @file AgentModeEngine.ts
 * Advanced Multi-turn ReAct Autonomous Agent for complex Android phone tasks.
 * Uses concise action rationales and structured outcomes (no private chain-of-thought).
 * Supports multimodal screenshot inputs when vision model is configured.
 * Implements progress tracking, action evidence, recovery, task deadlines, and cancellation.
 */

import { AIProvider, ChatMessage, MessageContentBlock } from '../types/provider.ts';
import { ExecutionEngine, ExecutionOptions } from '../execution/ExecutionEngine.ts';
import { DeviceAdapterInterface } from '../types/device.ts';
import { ObservationEngine } from '../observation/ObservationEngine.ts';
import { SecurityGuard } from '../security/SecurityGuard.ts';
import { ResourceManager } from '../resources/ResourceManager.ts';
import { ActionValidator } from '../actions/ActionValidator.ts';
import { ActionResult } from '../types/verification.ts';
import { AnyActionItem } from '../types/actions.ts';
import { z } from 'zod';
import { AgentStepDecisionSchema } from '../schemas/action-schema.ts';

export type AgentStepDecision = z.infer<typeof AgentStepDecisionSchema>;

export interface AgentTaskReport {
  taskId: string;
  goal: string;
  completed: boolean;
  blocked: boolean;
  blockReason?: string;
  totalSteps: number;
  progressPercentage: number;
  actionHistory: ActionResult[];
  finalObservationSummary: string;
  tokenUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    aiCalls: number;
  };
  durationMs: number;
  tenantId?: string;
  deviceId?: string;
}

export class AgentModeEngine {
  private aiProvider: AIProvider;
  private device: DeviceAdapterInterface;
  private executionEngine: ExecutionEngine;
  private securityGuard: SecurityGuard;
  private resourceManager: ResourceManager;

  constructor(
    aiProvider: AIProvider,
    device: DeviceAdapterInterface,
    executionEngine: ExecutionEngine,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager
  ) {
    this.aiProvider = aiProvider;
    this.device = device;
    this.executionEngine = executionEngine;
    this.securityGuard = securityGuard || new SecurityGuard();
    this.resourceManager = resourceManager || new ResourceManager();
  }

  /**
   * Executes a complex task autonomously using an iterative ReAct cycle.
   */
  public async runAutonomousTask(
    instruction: string,
    previousContext?: string,
    options: ExecutionOptions = {}
  ): Promise<AgentTaskReport> {
    const taskId = 'task_agent_' + Date.now();
    const startTime = Date.now();
    const actionHistory: ActionResult[] = [];
    const maxSteps = this.resourceManager.getLimits().maxAgentSteps;
    const dimensions = await this.device.getScreenDimensions();
    const hasVisionModel = this.aiProvider.hasVisionSupport();

    let step = 0;
    let isTaskFinished = false;
    let isBlocked = false;
    let blockReason: string | undefined = undefined;
    let finalSummary = '';
    let currentProgress = 0;

    while (step < maxSteps && !isTaskFinished && !isBlocked) {
      step++;

      // 1. Check cancellation
      if (options.abortSignal?.aborted) {
        return {
          taskId,
          goal: instruction,
          completed: false,
          blocked: true,
          blockReason: 'Task cancelled by user request.',
          totalSteps: step,
          progressPercentage: currentProgress,
          actionHistory,
          finalObservationSummary: 'Cancelled during step ' + step,
          tokenUsage: {
            inputTokens: this.resourceManager.getMetrics().usage.inputTokens,
            outputTokens: this.resourceManager.getMetrics().usage.outputTokens,
            totalTokens: this.resourceManager.getMetrics().usage.totalTokens,
            aiCalls: this.resourceManager.getMetrics().usage.aiCallsCount,
          },
          durationMs: Date.now() - startTime,
          tenantId: options.tenantId,
          deviceId: options.deviceId,
        };
      }

      // 2. Check deadline
      if (options.deadlineAt && Date.now() > options.deadlineAt) {
        return {
          taskId,
          goal: instruction,
          completed: false,
          blocked: true,
          blockReason: 'Task execution deadline elapsed.',
          totalSteps: step,
          progressPercentage: currentProgress,
          actionHistory,
          finalObservationSummary: 'Deadline exceeded during step ' + step,
          tokenUsage: {
            inputTokens: this.resourceManager.getMetrics().usage.inputTokens,
            outputTokens: this.resourceManager.getMetrics().usage.outputTokens,
            totalTokens: this.resourceManager.getMetrics().usage.totalTokens,
            aiCalls: this.resourceManager.getMetrics().usage.aiCallsCount,
          },
          durationMs: Date.now() - startTime,
          tenantId: options.tenantId,
          deviceId: options.deviceId,
        };
      }

      // 3. Observe Device Screen State (capture screenshot if vision model is configured)
      const currentScreen = await this.device.captureScreenState({
        captureScreenshot: hasVisionModel,
      });

      const promptElements = ObservationEngine.formatElementsForPrompt(currentScreen, 25);
      const safeScreenText = this.securityGuard.wrapUntrustedScreenContext(
        currentScreen.allVisibleTexts
      );

      // 4. Format history of steps so far with honest evidence
      const historySummary = actionHistory
        .map(
          (h, idx) =>
            `Step #${idx + 1}: ${h.actionType} -> Status: ${h.verification.status} (${h.verification.reason})`
        )
        .join('\n');

      // 5. Build prompt text
      const promptText = `
TASK GOAL: "${instruction}"
${previousContext ? `PREVIOUS TASK CONTEXT:\n${previousContext}` : ''}

CURRENT EXECUTION STEP: #${step} of ${maxSteps} maximum allowed steps.
ESTIMATED TASK PROGRESS: ${currentProgress}%

PREVIOUS ACTIONS IN THIS TASK:
${historySummary || 'None yet. This is the first step.'}

CURRENT DEVICE FOREGROUND:
${promptElements}

${safeScreenText}

INSTRUCTIONS:
1. Examine the current device state and determine if the goal is already completed.
2. If completed, set "taskCompleted": true and provide "goalAchievedProof".
3. If blocked or unable to proceed safely, set "isBlocked": true and provide "blockReason".
4. Otherwise, choose the SINGLE NEXT BEST ACTION ("nextAction") to make progress.
5. Provide a concise 1-2 sentence "rationale" explaining why this action was chosen. DO NOT output private chain-of-thought.
6. If the previous step failed or was UNVERIFIED, formulate an alternate recovery action (e.g. scroll, tap alternative control, retry).
7. Output ONLY raw JSON conforming strictly to the requested AgentStepDecision schema.
`;

      // 6. Build message content (multimodal if screenshot available and vision model configured)
      const messageBlocks: MessageContentBlock[] = [
        { type: 'text', text: promptText },
      ];

      if (hasVisionModel && currentScreen.screenshotBase64) {
        messageBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/png',
            data: currentScreen.screenshotBase64.replace(/^data:image\/[a-z]+;base64,/, ''),
          },
        });
      }

      const schemaGuide = `
{
  "rationale": "Concise 1-2 sentence rationale explaining why this action was chosen",
  "taskCompleted": boolean,
  "isBlocked": boolean,
  "blockReason": "string (optional)",
  "goalAchievedProof": "string (optional)",
  "progressPercentage": number (0-100),
  "nextAction": {
    "id": "act_step_${step}",
    "type": "launch_app" | "close_app" | "tap" | "swipe" | "type_text" | "press_nav_button" | "wait",
    "params": { ... },
    "description": "Short description of this specific action",
    "rationale": "Short rationale",
    "expectedResult": { "type": "app_opened" | "app_closed" | "text_present" | "screen_changed" | "message_sent", "target": "string", "description": "string" }
  }
}
`;

      const aiResponse = await this.aiProvider.generateStructuredPlan<AgentStepDecision>(
        [{ role: 'user', content: messageBlocks }],
        schemaGuide,
        {
          abortSignal: options.abortSignal,
          temperature: 0.1,
          maxTokens: 1024,
        }
      );

      // Record AI call token consumption
      this.resourceManager.recordAiCall(
        aiResponse.usage.inputTokens,
        aiResponse.usage.outputTokens,
        this.aiProvider.getDefaultModel()
      );

      // Validate Agent Decision
      const validation = ActionValidator.validateAgentDecision(aiResponse.data, dimensions);
      if (!validation.valid) {
        throw new Error(
          `Agent step #${step} output failed validation: ${validation.errors.join(', ')}`
        );
      }

      const decision = validation.data;
      if (typeof decision.progressPercentage === 'number') {
        currentProgress = decision.progressPercentage;
      } else {
        currentProgress = Math.min(95, Math.round((step / maxSteps) * 100));
      }

      if (decision.taskCompleted) {
        isTaskFinished = true;
        currentProgress = 100;
        finalSummary = decision.goalAchievedProof || 'Task goal achieved successfully.';
        break;
      }

      if (decision.isBlocked) {
        isBlocked = true;
        blockReason = decision.blockReason || 'Agent determined task is blocked.';
        finalSummary = blockReason;
        break;
      }

      if (decision.nextAction) {
        const actionItem = decision.nextAction as AnyActionItem;
        actionItem.tenantId = options.tenantId;
        actionItem.deviceId = options.deviceId;

        options.onActionStart?.(actionItem, step, maxSteps);

        // Execute action through ExecutionEngine
        const result = await this.executionEngine.executeAction(actionItem, options);
        actionHistory.push(result);
        options.onActionResult?.(result);

        // If hard security failure or explicit block on dangerous action, evaluate stop condition
        if (result.verification.status === 'FAILURE' && actionItem.isDangerous) {
          isBlocked = true;
          blockReason = `Critical failure on sensitive action #${step}: ${result.verification.reason}`;
          finalSummary = blockReason;
          break;
        }
      }
    }

    if (!isTaskFinished && !isBlocked && step >= maxSteps) {
      blockReason = `Agent exceeded maximum allowed step limit (${maxSteps}). Task halted.`;
      finalSummary = blockReason;
      isBlocked = true;
    }

    const metrics = this.resourceManager.getMetrics();

    return {
      taskId,
      goal: instruction,
      completed: isTaskFinished,
      blocked: isBlocked,
      blockReason,
      totalSteps: step,
      progressPercentage: isTaskFinished ? 100 : currentProgress,
      actionHistory,
      finalObservationSummary: finalSummary,
      tokenUsage: {
        inputTokens: metrics.usage.inputTokens,
        outputTokens: metrics.usage.outputTokens,
        totalTokens: metrics.usage.totalTokens,
        aiCalls: metrics.usage.aiCallsCount,
      },
      durationMs: Date.now() - startTime,
      tenantId: options.tenantId,
      deviceId: options.deviceId,
    };
  }
}

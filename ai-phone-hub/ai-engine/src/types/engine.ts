/**
 * @file engine.ts
 * Engine configuration, resource limits, and execution event interfaces.
 */

import { ActionPlan, AnyActionItem } from './actions.ts';
import { ActionResult } from './verification.ts';
import { TokenUsage } from './provider.ts';

export interface ResourceLimits {
  maxAiCallsPerTask: number;
  tokenBudgetPerTask: number;
  maxAgentSteps: number;
  maxRetriesPerAction: number;
  actionTimeoutMs: number;
  totalTaskTimeoutMs: number;
  deadlineMs?: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  maxAiCallsPerTask: 15,
  tokenBudgetPerTask: 50_000,
  maxAgentSteps: 12,
  maxRetriesPerAction: 2,
  actionTimeoutMs: 10_000,
  totalTaskTimeoutMs: 120_000,
};

export interface TaskContext {
  taskId: string;
  userInstruction: string;
  previousTaskContext?: string;
  startedAt: number;
  deadlineAt?: number;
  mode: 'fast' | 'agent';
  currentStepIndex: number;
  totalEstimatedSteps?: number;
  progressPercentage?: number;
  actionHistory: ActionResult[];
  usage: TokenUsage;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'BLOCKED' | 'FAILED' | 'CANCELLED';
  finalSummary?: string;
  failureReason?: string;
  tenantId?: string;
  deviceId?: string;
}

export interface EngineEventMap {
  'task:start': { taskId: string; instruction: string; mode: 'fast' | 'agent'; tenantId?: string; deviceId?: string };
  'task:progress': { taskId: string; step: number; total: number; progressPercentage: number; description: string };
  'task:plan': { taskId: string; plan: ActionPlan };
  'action:start': { taskId: string; action: AnyActionItem; stepNumber: number };
  'action:result': { taskId: string; result: ActionResult };
  'action:approval_required': { taskId: string; action: AnyActionItem; prompt: string };
  'security:alert': { taskId: string; threat: string; details: string };
  'resource:usage': { taskId: string; usage: TokenUsage };
  'task:complete': { taskId: string; context: TaskContext };
  'task:failed': { taskId: string; error: string; context: TaskContext };
}

export type EngineEventListener<E extends keyof EngineEventMap> = (data: EngineEventMap[E]) => void;

/**
 * @file security.ts
 * Security models, prompt injection policies, and approval interfaces.
 */

import { ActionType, AnyActionItem } from './actions.ts';

export type ActionRiskLevel = 'SAFE' | 'SENSITIVE' | 'FORBIDDEN';

export interface SecurityPolicy {
  blockedPackages: string[];
  sensitivePackages: string[];
  sensitiveActionTypes: ActionType[];
  allowArbitraryShell: boolean; // Always false
  maxCoordinateBounds?: { maxX: number; maxY: number };
  prohibitedTextPatterns: RegExp[];
  sensitiveTapKeywords: string[];
  sensitiveTextInputPatterns: RegExp[];
}

export interface SecurityEvaluation {
  allowed: boolean;
  riskLevel: ActionRiskLevel;
  reasons: string[];
  requiresApproval: boolean;
  approvalPrompt?: string;
  triggeredPolicyRule?: string;
}

export type ApprovalHandler = (
  action: AnyActionItem,
  prompt: string,
  context?: { tenantId?: string; deviceId?: string }
) => Promise<boolean>;

export interface PromptInjectionCheckResult {
  detected: boolean;
  patternsMatched: string[];
  sanitizedText: string;
  threatLevel: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
}

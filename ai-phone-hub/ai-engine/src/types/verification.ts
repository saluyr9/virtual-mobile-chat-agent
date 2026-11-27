/**
 * @file verification.ts
 * Verification types for honest, evidence-based confirmation of device actions.
 */

import { ScreenChangeDiff, ScreenState } from './observation.ts';
import { ExpectedResult } from './actions.ts';

export type VerificationStatus = 'SUCCESS' | 'FAILURE' | 'UNVERIFIED';

export interface MessageEvidence {
  intendedMessage?: string;
  foundInTranscript: boolean;
  deliveryStatusFound: boolean;
  statusLabel?: 'sent' | 'delivered' | 'read' | 'pending' | 'failed' | 'not_found';
  honestCaveat: string;
}

export interface VerificationEvidence {
  timestamp: number;
  actionId: string;
  expectedResult?: ExpectedResult;
  status: VerificationStatus;
  confidenceScore: number; // 0.0 - 1.0
  reason: string;
  beforePackage: string;
  afterPackage: string;
  matchedCriteria: string[];
  unmatchedCriteria: string[];
  screenDiffSummary: string;
  honestNote?: string;
  messageEvidence?: MessageEvidence;
  evidenceData?: Record<string, unknown>;
  limitations?: string[];
}

export interface ActionResult {
  actionId: string;
  actionType: string;
  success: boolean;
  executionDurationMs: number;
  error?: string;
  beforeObservation?: ScreenState;
  afterObservation?: ScreenState;
  diff?: ScreenChangeDiff;
  verification: VerificationEvidence;
  tenantId?: string;
  deviceId?: string;
}

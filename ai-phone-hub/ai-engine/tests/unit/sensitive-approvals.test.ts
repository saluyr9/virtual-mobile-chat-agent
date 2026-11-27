/**
 * @file sensitive-approvals.test.ts
 * Unit tests for SecurityGuard sensitive operation gates on taps, text input,
 * and system settings.
 */

import { SecurityGuard } from '../../src/security/SecurityGuard.ts';
import { AnyActionItem } from '../../src/types/actions.ts';
import { ScreenState } from '../../src/types/observation.ts';

export async function runSensitiveApprovalsTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const security = new SecurityGuard();

  // Test 1: Tap on sensitive action keyword requires user approval
  try {
    const sensitiveTapAction: AnyActionItem = {
      id: 'act_tap_delete',
      type: 'tap',
      params: { x: 500, y: 1200, description: 'Tap Delete account button' },
      description: 'Delete user account',
    };

    const evalRes = security.evaluateAction(sensitiveTapAction);
    if (!evalRes.requiresApproval) {
      throw new Error('Expected Delete tap to require user approval');
    }
    if (evalRes.riskLevel !== 'SENSITIVE') {
      throw new Error(`Expected risk SENSITIVE, got: ${evalRes.riskLevel}`);
    }
    if (!evalRes.approvalPrompt?.includes('delete')) {
      throw new Error(`Approval prompt should mention delete: ${evalRes.approvalPrompt}`);
    }

    results.push({ name: 'SensitiveApprovals: Requires human approval for sensitive tap operations', passed: true });
  } catch (err: any) {
    results.push({ name: 'SensitiveApprovals: Requires human approval for sensitive tap operations', passed: false, error: err.message });
  }

  // Test 2: Typing credit card or SSN requires user approval
  try {
    const sensitiveTypeAction: AnyActionItem = {
      id: 'act_type_card',
      type: 'type_text',
      params: { text: '4111 2222 3333 4444' }, // Credit card format
      description: 'Enter payment card number',
    };

    const evalRes = security.evaluateAction(sensitiveTypeAction);
    if (!evalRes.requiresApproval) {
      throw new Error('Expected typing credit card to require approval');
    }
    if (evalRes.riskLevel !== 'SENSITIVE') {
      throw new Error(`Expected riskLevel SENSITIVE, got: ${evalRes.riskLevel}`);
    }

    results.push({ name: 'SensitiveApprovals: Requires human approval when typing payment cards or credentials', passed: true });
  } catch (err: any) {
    results.push({ name: 'SensitiveApprovals: Requires human approval when typing payment cards or credentials', passed: false, error: err.message });
  }

  // Test 3: Tap on UI element with sensitive text in current screen context
  try {
    const currentScreen: ScreenState = {
      timestamp: Date.now(),
      currentPackage: 'com.example.app',
      dimensions: { width: 1080, height: 2400 },
      allVisibleTexts: ['Factory reset'],
      elements: [
        {
          id: 'btn_reset',
          text: 'Factory reset',
          bounds: { left: 100, top: 400, right: 900, bottom: 500, centerX: 500, centerY: 450 },
          clickable: true,
          visible: true,
        },
      ],
      hasVisionSupport: false,
    };

    const tapCoordinatesAction: AnyActionItem = {
      id: 'act_tap_coords',
      type: 'tap',
      params: { x: 500, y: 450 }, // No description, but lands on Factory reset!
      description: 'Tap screen position',
    };

    const evalRes = security.evaluateAction(tapCoordinatesAction, currentScreen);
    if (!evalRes.requiresApproval) {
      throw new Error('Expected tap on Factory reset element to require approval');
    }

    results.push({ name: 'SensitiveApprovals: Context-aware screen element inspection triggers approval', passed: true });
  } catch (err: any) {
    results.push({ name: 'SensitiveApprovals: Context-aware screen element inspection triggers approval', passed: false, error: err.message });
  }

  return results;
}

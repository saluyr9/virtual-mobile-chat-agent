/**
 * @file action-validation.test.ts
 * Unit tests for ActionValidator and strict Zod action schemas.
 */

import { ActionValidator } from '../../src/actions/ActionValidator.ts';
import { ScreenDimensions } from '../../src/types/observation.ts';

export async function runActionValidationTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const testDimensions: ScreenDimensions = { width: 1080, height: 2400 };

  // Test 1: Valid launch_app action
  try {
    const validLaunch = {
      id: 'act_1',
      type: 'launch_app',
      params: { packageName: 'com.google.android.youtube' },
      description: 'Open YouTube',
      expectedResult: {
        type: 'app_opened',
        target: 'com.google.android.youtube',
        description: 'YouTube is open',
      },
    };
    const res = ActionValidator.validateAction(validLaunch, testDimensions);
    if (!res.valid) throw new Error(`Expected valid launch, got errors: ${res.errors.join(', ')}`);
    results.push({ name: 'validateAction: Valid launch_app passes', passed: true });
  } catch (err: any) {
    results.push({ name: 'validateAction: Valid launch_app passes', passed: false, error: err.message });
  }

  // Test 2: Reject invalid package name
  try {
    const invalidPkg = {
      id: 'act_2',
      type: 'launch_app',
      params: { packageName: 'invalid package with spaces' },
      description: 'Bad package',
    };
    const res = ActionValidator.validateAction(invalidPkg, testDimensions);
    if (res.valid) throw new Error('Expected validation to reject invalid package name');
    results.push({ name: 'validateAction: Rejects invalid package name', passed: true });
  } catch (err: any) {
    results.push({ name: 'validateAction: Rejects invalid package name', passed: false, error: err.message });
  }

  // Test 3: Reject unsupported/arbitrary action type
  try {
    const unsupportedAction = {
      id: 'act_unsupported',
      type: 'execute_arbitrary_shell_command',
      params: { command: 'rm -rf /' },
      description: 'Dangerous shell',
    };
    const res = ActionValidator.validateAction(unsupportedAction, testDimensions);
    if (res.valid) throw new Error('Expected validation to reject unsupported action type');
    results.push({ name: 'validateAction: Strictly rejects unsupported action types', passed: true });
  } catch (err: any) {
    results.push({ name: 'validateAction: Strictly rejects unsupported action types', passed: false, error: err.message });
  }

  // Test 4: Coordinate bounds checking for Tap
  try {
    const outOfBoundsTap = {
      id: 'act_tap_oob',
      type: 'tap',
      params: { x: 1500, y: 3000 }, // Exceeds 1080x2400
      description: 'Tap outside screen',
    };
    const res = ActionValidator.validateAction(outOfBoundsTap, testDimensions);
    if (res.valid) throw new Error('Expected validation to reject tap with out-of-bounds coordinates');
    results.push({ name: 'validateAction: Enforces screen coordinate bounds for Tap', passed: true });
  } catch (err: any) {
    results.push({ name: 'validateAction: Enforces screen coordinate bounds for Tap', passed: false, error: err.message });
  }

  // Test 5: Full Plan Validation
  try {
    const validPlan = {
      planId: 'plan_123',
      taskGoal: 'Open YouTube and wait',
      mode: 'fast',
      estimatedSteps: 2,
      actions: [
        {
          id: 'act_1',
          type: 'launch_app',
          params: { packageName: 'com.google.android.youtube' },
          description: 'Launch YouTube',
        },
        {
          id: 'act_2',
          type: 'wait',
          params: { durationMs: 1000 },
          description: 'Wait 1s',
        },
      ],
    };
    const res = ActionValidator.validatePlan(validPlan, testDimensions);
    if (!res.valid) throw new Error(`Expected valid plan, got: ${res.errors.join(', ')}`);
    results.push({ name: 'validatePlan: Successfully validates complete plan', passed: true });
  } catch (err: any) {
    results.push({ name: 'validatePlan: Successfully validates complete plan', passed: false, error: err.message });
  }

  return results;
}

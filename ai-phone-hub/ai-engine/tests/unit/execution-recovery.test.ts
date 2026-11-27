/**
 * @file execution-recovery.test.ts
 * Tests ExecutionEngine circuit breaker, failure recovery, cancellation, and timeout resilience.
 */

import { ExecutionEngine } from '../../src/execution/ExecutionEngine.ts';
import { MockDeviceAdapter } from '../../src/device/MockDeviceAdapter.ts';
import { ActionPlan } from '../../src/types/actions.ts';

export async function runExecutionRecoveryTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  // Test 1: Immediate cancellation via AbortSignal
  try {
    const device = new MockDeviceAdapter();
    const execution = new ExecutionEngine(device);

    const controller = new AbortController();
    controller.abort(); // Pre-aborted

    const plan: ActionPlan = {
      planId: 'plan_abort_test',
      taskGoal: 'Test cancellation',
      mode: 'fast',
      estimatedSteps: 2,
      actions: [
        {
          id: 'act_1',
          type: 'launch_app',
          params: { packageName: 'com.google.android.youtube' },
          description: 'Launch YouTube',
        },
      ],
    };

    const res = await execution.executePlan(plan, { abortSignal: controller.signal });
    if (res.completed) throw new Error('Expected execution to be cancelled');
    if (!res.stopReason?.includes('cancelled')) {
      throw new Error(`Unexpected stop reason: ${res.stopReason}`);
    }

    results.push({ name: 'ExecutionEngine: Supports immediate cancellation via AbortSignal', passed: true });
  } catch (err: any) {
    results.push({ name: 'ExecutionEngine: Supports immediate cancellation via AbortSignal', passed: false, error: err.message });
  }

  // Test 2: Circuit breaker stops execution on repeated failures
  try {
    const device = new MockDeviceAdapter();
    const execution = new ExecutionEngine(device);

    // Plan with 3 identical taps on non-existent app or invalid state
    const plan: ActionPlan = {
      planId: 'plan_circuit_test',
      taskGoal: 'Test circuit breaker',
      mode: 'fast',
      estimatedSteps: 3,
      actions: [
        {
          id: 'act_fail_1',
          type: 'tap',
          params: { x: 999, y: 999 },
          description: 'Tap empty space requiring change',
          expectedResult: {
            type: 'text_present',
            target: 'NON_EXISTENT_TEXT_TRIGGER',
            description: 'Expect non-existent text',
          },
        },
        {
          id: 'act_fail_2',
          type: 'tap',
          params: { x: 999, y: 999 },
          description: 'Repeat identical tap',
          expectedResult: {
            type: 'text_present',
            target: 'NON_EXISTENT_TEXT_TRIGGER',
            description: 'Expect non-existent text',
          },
        },
        {
          id: 'act_fail_3',
          type: 'tap',
          params: { x: 999, y: 999 },
          description: 'Third identical tap',
          expectedResult: {
            type: 'text_present',
            target: 'NON_EXISTENT_TEXT_TRIGGER',
            description: 'Expect non-existent text',
          },
        },
      ],
    };

    const res = await execution.executePlan(plan);
    if (res.completed) throw new Error('Expected plan to fail due to repeated failure');

    results.push({ name: 'ExecutionEngine: Circuit breaker halts repeating failing actions', passed: true });
  } catch (err: any) {
    results.push({ name: 'ExecutionEngine: Circuit breaker halts repeating failing actions', passed: false, error: err.message });
  }

  return results;
}

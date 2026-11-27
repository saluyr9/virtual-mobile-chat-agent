/**
 * @file fast-mode.test.ts
 * Unit tests for FastModeEngine: verifies zero-call deterministic execution
 * and single-shot plan generation.
 */

import { FastModeEngine } from '../../src/modes/FastModeEngine.ts';
import { MockAIProvider } from '../../src/providers/MockAIProvider.ts';
import { MockDeviceAdapter } from '../../src/device/MockDeviceAdapter.ts';
import { ExecutionEngine } from '../../src/execution/ExecutionEngine.ts';
import { ResourceManager } from '../../src/resources/ResourceManager.ts';

export async function runFastModeTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const device = new MockDeviceAdapter();
  const mockAI = new MockAIProvider();
  const resourceManager = new ResourceManager();
  const executionEngine = new ExecutionEngine(device, undefined, resourceManager);
  const fastEngine = new FastModeEngine(mockAI, executionEngine, resourceManager);

  // Test 1: Zero-call deterministic execution for "Open YouTube"
  try {
    resourceManager.startTask();
    const res = await fastEngine.executeFastCommand('Open YouTube');

    if (!res.completed) {
      throw new Error(`Expected completed execution, but got: ${res.stopReason}`);
    }
    if (res.plan.actions.length !== 1) {
      throw new Error(`Expected 1 action, got ${res.plan.actions.length}`);
    }
    if (res.plan.actions[0].type !== 'launch_app') {
      throw new Error(`Expected launch_app action, got ${res.plan.actions[0].type}`);
    }

    const foreground = await device.getCurrentForegroundApp();
    if (foreground.packageName !== 'com.google.android.youtube') {
      throw new Error(`Expected device to be on YouTube, got ${foreground.packageName}`);
    }

    // CRITICAL: Ensure ZERO AI calls were spent!
    const metrics = resourceManager.getMetrics();
    if (metrics.usage.aiCallsCount !== 0) {
      throw new Error(`Expected 0 AI calls for deterministic command, spent ${metrics.usage.aiCallsCount}`);
    }

    results.push({ name: 'FastMode: Executes "Open YouTube" in 0 AI calls deterministically', passed: true });
  } catch (err: any) {
    results.push({ name: 'FastMode: Executes "Open YouTube" in 0 AI calls deterministically', passed: false, error: err.message });
  }

  // Test 2: Zero-call deterministic execution for "Press Home"
  try {
    resourceManager.startTask();
    const res = await fastEngine.executeFastCommand('Press Home');

    if (!res.completed) {
      throw new Error(`Expected completed execution: ${res.stopReason}`);
    }

    const foreground = await device.getCurrentForegroundApp();
    if (foreground.packageName !== 'com.google.android.apps.nexuslauncher') {
      throw new Error(`Expected launcher package, got ${foreground.packageName}`);
    }

    const metrics = resourceManager.getMetrics();
    if (metrics.usage.aiCallsCount !== 0) {
      throw new Error(`Expected 0 AI calls for "Press Home", got ${metrics.usage.aiCallsCount}`);
    }

    results.push({ name: 'FastMode: Executes "Press Home" in 0 AI calls', passed: true });
  } catch (err: any) {
    results.push({ name: 'FastMode: Executes "Press Home" in 0 AI calls', passed: false, error: err.message });
  }

  // Test 3: Single-shot plan generation for un-regexed command
  try {
    resourceManager.startTask();
    mockAI.queueResponse({
      planId: 'plan_single_shot_1',
      taskGoal: 'Tap the search bar',
      mode: 'fast',
      estimatedSteps: 1,
      actions: [
        {
          id: 'act_tap_search',
          type: 'tap',
          params: { x: 540, y: 260 },
          description: 'Tap search bar',
        },
      ],
    });

    const res = await fastEngine.executeFastCommand('Tap the search bar');
    if (!res.completed) {
      throw new Error(`Expected single-shot plan to complete: ${res.stopReason}`);
    }
    const metrics = resourceManager.getMetrics();
    if (metrics.usage.aiCallsCount !== 1) {
      throw new Error(`Expected exactly 1 AI call for single-shot plan, got ${metrics.usage.aiCallsCount}`);
    }

    results.push({ name: 'FastMode: Single-shot planner generates valid plan with 1 AI call', passed: true });
  } catch (err: any) {
    results.push({ name: 'FastMode: Single-shot planner generates valid plan with 1 AI call', passed: false, error: err.message });
  }

  return results;
}

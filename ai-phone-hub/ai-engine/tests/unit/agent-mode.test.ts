/**
 * @file agent-mode.test.ts
 * Unit tests for AgentModeEngine: verifies iterative ReAct loop, observation handling,
 * multi-step progress, and termination when completed.
 */

import { AgentModeEngine } from '../../src/modes/AgentModeEngine.ts';
import { MockAIProvider } from '../../src/providers/MockAIProvider.ts';
import { MockDeviceAdapter } from '../../src/device/MockDeviceAdapter.ts';
import { ExecutionEngine } from '../../src/execution/ExecutionEngine.ts';
import { ResourceManager } from '../../src/resources/ResourceManager.ts';
import { SecurityGuard } from '../../src/security/SecurityGuard.ts';

export async function runAgentModeTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  // Test 1: Agent executes a 2-step sequence (Launch YouTube -> Tap video -> Complete)
  try {
    const device = new MockDeviceAdapter();
    const mockAI = new MockAIProvider();
    const security = new SecurityGuard();
    const resourceManager = new ResourceManager();
    const execution = new ExecutionEngine(device, security, resourceManager);
    const agent = new AgentModeEngine(mockAI, device, execution, security, resourceManager);

    // Queue Step 1: Open YouTube
    mockAI.queueResponse({
      thought: 'Task requires YouTube. App is currently not open. Opening YouTube first.',
      taskCompleted: false,
      isBlocked: false,
      nextAction: {
        id: 'agent_act_1',
        type: 'launch_app',
        params: { packageName: 'com.google.android.youtube' },
        description: 'Launch YouTube app',
        expectedResult: {
          type: 'app_opened',
          target: 'com.google.android.youtube',
          description: 'YouTube is open',
        },
      },
    });

    // Queue Step 2: Goal achieved, complete task
    mockAI.queueResponse({
      thought: 'YouTube is now visible in the foreground with recommended video list. Goal is fulfilled.',
      taskCompleted: true,
      isBlocked: false,
      goalAchievedProof: 'YouTube app launched and active on screen.',
    });

    resourceManager.startTask();
    const report = await agent.runAutonomousTask('Open YouTube and verify home feed is loaded');

    if (!report.completed) {
      throw new Error(`Expected agent task to complete successfully, but got: ${report.blockReason}`);
    }
    if (report.totalSteps !== 2) {
      throw new Error(`Expected exactly 2 agent steps, got ${report.totalSteps}`);
    }
    if (report.actionHistory.length !== 1) {
      throw new Error(`Expected 1 executed action in history, got ${report.actionHistory.length}`);
    }

    const fg = await device.getCurrentForegroundApp();
    if (fg.packageName !== 'com.google.android.youtube') {
      throw new Error(`Expected device to be in YouTube, found ${fg.packageName}`);
    }

    results.push({ name: 'AgentMode: Executes multi-turn ReAct task to verified completion', passed: true });
  } catch (err: any) {
    results.push({ name: 'AgentMode: Executes multi-turn ReAct task to verified completion', passed: false, error: err.message });
  }

  // Test 2: Agent detects blocked state gracefully
  try {
    const device = new MockDeviceAdapter();
    const mockAI = new MockAIProvider();
    const security = new SecurityGuard();
    const resourceManager = new ResourceManager();
    const execution = new ExecutionEngine(device, security, resourceManager);
    const agent = new AgentModeEngine(mockAI, device, execution, security, resourceManager);

    mockAI.queueResponse({
      thought: 'Requested item requires Wi-Fi connection, but device is offline.',
      taskCompleted: false,
      isBlocked: true,
      blockReason: 'Device is offline and network is unreachable.',
    });

    resourceManager.startTask();
    const report = await agent.runAutonomousTask('Download huge file');

    if (report.completed) throw new Error('Expected task NOT to complete');
    if (!report.blocked) throw new Error('Expected task to be marked blocked');
    if (!report.blockReason?.includes('Device is offline')) {
      throw new Error(`Unexpected block reason: ${report.blockReason}`);
    }

    results.push({ name: 'AgentMode: Halts cleanly and reports reason when task is blocked', passed: true });
  } catch (err: any) {
    results.push({ name: 'AgentMode: Halts cleanly and reports reason when task is blocked', passed: false, error: err.message });
  }

  return results;
}

/**
 * @file FastModeEngine.ts
 * High-speed execution engine for simple, deterministic Android commands.
 * Minimizes unnecessary AI calls:
 * - 0-call instant pattern matching for common commands (Open YouTube, close app, press home/back, wait)
 * - 1-call minimal structured plan generation for single-target commands
 * - Executes deterministic actions quickly without unnecessary reasoning loops
 */

import { ActionPlan } from '../types/actions.ts';
import { AIProvider } from '../types/provider.ts';
import { ExecutionEngine, ExecutionOptions } from '../execution/ExecutionEngine.ts';
import { ActionResult } from '../types/verification.ts';
import { ActionValidator } from '../actions/ActionValidator.ts';
import { ResourceManager } from '../resources/ResourceManager.ts';

// Well-known Android package shortcuts
const PACKAGE_SHORTCUTS: Record<string, string> = {
  youtube: 'com.google.android.youtube',
  settings: 'com.android.settings',
  messages: 'com.google.android.apps.messaging',
  chrome: 'com.android.chrome',
  maps: 'com.google.android.apps.maps',
  camera: 'com.google.android.GoogleCamera',
  clock: 'com.google.android.deskclock',
  calculator: 'com.google.android.calculator',
  contacts: 'com.google.android.contacts',
  photos: 'com.google.android.apps.photos',
  playstore: 'com.android.vending',
  gmail: 'com.google.android.gm',
  whatsapp: 'com.whatsapp',
  spotify: 'com.spotify.music',
  twitter: 'com.twitter.android',
  x: 'com.twitter.android',
};

export class FastModeEngine {
  private aiProvider: AIProvider;
  private executionEngine: ExecutionEngine;
  private resourceManager: ResourceManager;

  constructor(
    aiProvider: AIProvider,
    executionEngine: ExecutionEngine,
    resourceManager?: ResourceManager
  ) {
    this.aiProvider = aiProvider;
    this.executionEngine = executionEngine;
    this.resourceManager = resourceManager || new ResourceManager();
  }

  /**
   * Evaluates if instruction can be handled deterministically without an AI call.
   */
  public matchDeterministicPlan(
    instruction: string,
    context?: { tenantId?: string; deviceId?: string }
  ): ActionPlan | null {
    const text = instruction.trim().toLowerCase();

    // 1. "Press Home" / "Go to home screen"
    if (/^(?:press\s+)?home(?:\s+screen|\s+button)?$/i.test(text) || /^go\s+home$/i.test(text)) {
      return {
        planId: 'plan_fast_home_' + Date.now(),
        taskGoal: instruction,
        mode: 'fast',
        estimatedSteps: 1,
        actions: [
          {
            id: 'fast_act_home',
            type: 'press_nav_button',
            params: { button: 'home' },
            description: 'Press Home button to return to launcher',
            rationale: 'Direct navigation to the system home screen.',
            expectedResult: {
              type: 'app_opened',
              target: 'launcher',
              description: 'Navigated to home screen',
            },
          },
        ],
        rationale: 'Deterministic zero-call navigation to home.',
        tenantId: context?.tenantId,
        deviceId: context?.deviceId,
      };
    }

    // 2. "Press Back"
    if (/^(?:press\s+)?back(?:\s+button)?$/i.test(text) || /^go\s+back$/i.test(text)) {
      return {
        planId: 'plan_fast_back_' + Date.now(),
        taskGoal: instruction,
        mode: 'fast',
        estimatedSteps: 1,
        actions: [
          {
            id: 'fast_act_back',
            type: 'press_nav_button',
            params: { button: 'back' },
            description: 'Press Back button',
            rationale: 'Navigate to previous view.',
            expectedResult: {
              type: 'screen_changed',
              description: 'Screen navigated back',
            },
          },
        ],
        rationale: 'Deterministic zero-call back navigation.',
        tenantId: context?.tenantId,
        deviceId: context?.deviceId,
      };
    }

    // 3. "Open [App]" / "Launch [App]"
    const openAppMatch = text.match(/^(?:open|launch|start)\s+([a-z0-9_\s\.\-]+)$/i);
    if (openAppMatch) {
      const appKey = openAppMatch[1].trim().toLowerCase().replace(/\s+/g, '');
      const packageName = PACKAGE_SHORTCUTS[appKey];
      if (packageName) {
        return {
          planId: 'plan_fast_launch_' + Date.now(),
          taskGoal: instruction,
          mode: 'fast',
          estimatedSteps: 1,
          actions: [
            {
              id: 'fast_act_open_app',
              type: 'launch_app',
              params: { packageName },
              description: `Launch application ${openAppMatch[1].trim()}`,
              rationale: `Direct launch of known Android package '${packageName}'.`,
              expectedResult: {
                type: 'app_opened',
                target: packageName,
                description: `${openAppMatch[1].trim()} app is active in foreground`,
              },
            },
          ],
          rationale: `Deterministic zero-call app launch for known package '${packageName}'.`,
          tenantId: context?.tenantId,
          deviceId: context?.deviceId,
        };
      }
    }

    // 4. "Close [App]" / "Quit [App]"
    const closeAppMatch = text.match(/^(?:close|quit|stop)\s+([a-z0-9_\s\.\-]+)$/i);
    if (closeAppMatch) {
      const appKey = closeAppMatch[1].trim().toLowerCase().replace(/\s+/g, '');
      const packageName = PACKAGE_SHORTCUTS[appKey];
      if (packageName) {
        return {
          planId: 'plan_fast_close_' + Date.now(),
          taskGoal: instruction,
          mode: 'fast',
          estimatedSteps: 1,
          actions: [
            {
              id: 'fast_act_close_app',
              type: 'close_app',
              params: { packageName },
              description: `Close application ${closeAppMatch[1].trim()}`,
              rationale: `Direct close of known Android package '${packageName}'.`,
              expectedResult: {
                type: 'app_closed',
                target: packageName,
                description: `${closeAppMatch[1].trim()} app is closed`,
              },
            },
          ],
          rationale: `Deterministic zero-call app close for package '${packageName}'.`,
          tenantId: context?.tenantId,
          deviceId: context?.deviceId,
        };
      }
    }

    // 5. "Wait X seconds / ms"
    const waitMatch = text.match(/^wait\s+(\d+)\s*(s|sec|seconds?|ms|milliseconds?)?$/i);
    if (waitMatch) {
      const val = parseInt(waitMatch[1], 10);
      const unit = (waitMatch[2] || 's').toLowerCase();
      const durationMs = unit.startsWith('ms') ? val : val * 1000;
      return {
        planId: 'plan_fast_wait_' + Date.now(),
        taskGoal: instruction,
        mode: 'fast',
        estimatedSteps: 1,
        actions: [
          {
            id: 'fast_act_wait',
            type: 'wait',
            params: { durationMs, reason: 'User requested delay' },
            description: `Wait ${durationMs}ms`,
            rationale: 'Specified delay elapsed.',
          },
        ],
        rationale: 'Deterministic zero-call wait action.',
        tenantId: context?.tenantId,
        deviceId: context?.deviceId,
      };
    }

    return null;
  }

  /**
   * Plans and executes a fast-mode command.
   */
  public async executeFastCommand(
    instruction: string,
    options: ExecutionOptions = {}
  ): Promise<{
    plan: ActionPlan;
    results: ActionResult[];
    completed: boolean;
    stopReason?: string;
  }> {
    // 1. Try zero-AI deterministic matching first
    let plan = this.matchDeterministicPlan(instruction, {
      tenantId: options.tenantId,
      deviceId: options.deviceId,
    });

    // 2. If no direct regex match, use single-shot structured plan generation
    if (!plan) {
      plan = await this.generateSingleShotPlan(
        instruction,
        options.abortSignal,
        options.tenantId,
        options.deviceId
      );
    }

    // 3. Execute plan
    const execResult = await this.executionEngine.executePlan(plan, options);

    return {
      plan,
      results: execResult.results,
      completed: execResult.completed,
      stopReason: execResult.stopReason,
    };
  }

  /**
   * 1-Shot minimal AI call to produce structured ActionPlan without reasoning overhead.
   */
  public async generateSingleShotPlan(
    instruction: string,
    abortSignal?: AbortSignal,
    tenantId?: string,
    deviceId?: string
  ): Promise<ActionPlan> {
    const schemaGuide = `
Return a JSON object conforming exactly to this structure:
{
  "planId": "plan_fast_<random>",
  "taskGoal": "${instruction.replace(/"/g, '\\"')}",
  "mode": "fast",
  "estimatedSteps": number,
  "rationale": "Short explanation of why these actions fulfill the goal",
  "actions": [
    {
      "id": "act_1",
      "type": "launch_app" | "close_app" | "tap" | "swipe" | "type_text" | "press_nav_button" | "wait",
      "params": { ... },
      "description": string,
      "rationale": "Short rationale",
      "expectedResult": { "type": "app_opened" | "app_closed" | "text_present" | "screen_changed", "target": string, "description": string }
    }
  ]
}
`;

    const prompt = `Instruction: "${instruction}". Produce a concise, minimal action plan (1-3 steps max). Provide concise action rationales and output ONLY raw JSON.`;

    const response = await this.aiProvider.generateStructuredPlan<ActionPlan>(
      [{ role: 'user', content: prompt }],
      schemaGuide,
      {
        abortSignal,
        temperature: 0.0,
        maxTokens: 1024,
      }
    );

    this.resourceManager.recordAiCall(
      response.usage.inputTokens,
      response.usage.outputTokens,
      this.aiProvider.getDefaultModel()
    );

    const planData = {
      ...response.data,
      tenantId,
      deviceId,
    };

    const validation = ActionValidator.validatePlan(planData);
    if (!validation.valid) {
      throw new Error(
        `Fast Mode Plan generation produced invalid action schema: ${validation.errors.join(', ')}`
      );
    }

    return validation.data;
  }
}

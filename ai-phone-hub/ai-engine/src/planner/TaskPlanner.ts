/**
 * @file TaskPlanner.ts
 * High-level task planner for decomposing user instructions into ordered action plans.
 */

import { ActionPlan, AnyActionItem } from '../types/actions.ts';
import { AIProvider } from '../types/provider.ts';
import { ActionValidator } from '../actions/ActionValidator.ts';
import { ScreenDimensions } from '../types/observation.ts';

export class TaskPlanner {
  private aiProvider: AIProvider;

  constructor(aiProvider: AIProvider) {
    this.aiProvider = aiProvider;
  }

  /**
   * Generates a full structured plan from natural language instruction.
   */
  public async planTask(
    instruction: string,
    context?: string,
    dimensions?: ScreenDimensions
  ): Promise<ActionPlan> {
    const prompt = `
USER INSTRUCTION: "${instruction}"
${context ? `CONTEXT: ${context}` : ''}

Decompose this user instruction into a sequential series of valid Android actions.
Ensure each action has:
1. Valid coordinates within device bounds (${dimensions ? `${dimensions.width}x${dimensions.height}` : '1080x2400'})
2. Realistic Android package names (e.g. com.google.android.youtube)
3. Concrete expectedResult criteria (app_opened, text_present, screen_changed)

Output ONLY valid JSON matching the ActionPlan schema.
`;

    const schemaDescription = `
{
  "planId": "plan_<id>",
  "taskGoal": "string",
  "mode": "fast" | "agent",
  "estimatedSteps": number,
  "actions": [
    {
      "id": "act_1",
      "type": "launch_app" | "tap" | "swipe" | "type_text" | "press_nav_button" | "wait",
      "params": { ... },
      "description": "string",
      "expectedResult": { "type": "app_opened" | "text_present" | "screen_changed", "target": "string", "description": "string" }
    }
  ]
}
`;

    const response = await this.aiProvider.generateStructuredPlan<ActionPlan>(
      [{ role: 'user', content: prompt }],
      schemaDescription,
      { temperature: 0.1 }
    );

    const validation = ActionValidator.validatePlan(response.data, dimensions);
    if (!validation.valid) {
      throw new Error(`Plan validation failed: ${validation.errors.join('; ')}`);
    }

    return validation.data;
  }
}

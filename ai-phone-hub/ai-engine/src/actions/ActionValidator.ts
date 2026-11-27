/**
 * @file ActionValidator.ts
 * Rigorous validator for action plans and individual actions against
 * strict schemas and device physical bounds.
 */

import { z } from 'zod';
import {
  StrictActionItemSchema,
  ActionPlanSchema,
  AgentStepDecisionSchema,
} from '../schemas/action-schema.ts';
import { AnyActionItem, ActionPlan } from '../types/actions.ts';
import { ScreenDimensions } from '../types/observation.ts';

export interface ValidationSuccess<T> {
  valid: true;
  data: T;
  warnings?: string[];
}

export interface ValidationFailure {
  valid: false;
  errors: string[];
  raw?: unknown;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

export class ActionValidator {
  /**
   * Validates a single action item against strict Zod schema and coordinate boundaries.
   */
  public static validateAction(
    action: unknown,
    dimensions?: ScreenDimensions
  ): ValidationResult<AnyActionItem> {
    const parsed = StrictActionItemSchema.safeParse(action);

    if (!parsed.success) {
      const formattedErrors = parsed.error.issues.map((issue) => {
        const path = issue.path.join('.');
        return `[Path: ${path || 'root'}] ${issue.message}`;
      });
      return {
        valid: false,
        errors: formattedErrors,
        raw: action,
      };
    }

    const validatedAction = parsed.data as AnyActionItem;
    const warnings: string[] = [];

    // Screen bounds checking if device dimensions are known
    if (dimensions && dimensions.width > 0 && dimensions.height > 0) {
      const { width, height } = dimensions;

      if (validatedAction.type === 'tap') {
        const { x, y } = validatedAction.params;
        if (x > width || y > height) {
          return {
            valid: false,
            errors: [
              `Tap coordinates (${x}, ${y}) exceed screen dimensions (${width}x${height})`,
            ],
            raw: action,
          };
        }
      }

      if (validatedAction.type === 'swipe') {
        const { startX, startY, endX, endY } = validatedAction.params;
        if (
          startX > width ||
          startY > height ||
          endX > width ||
          endY > height
        ) {
          return {
            valid: false,
            errors: [
              `Swipe coordinates [(${startX},${startY}) -> (${endX},${endY})] exceed screen dimensions (${width}x${height})`,
            ],
            raw: action,
          };
        }
      }
    }

    return {
      valid: true,
      data: validatedAction,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  /**
   * Validates a complete action plan.
   */
  public static validatePlan(
    plan: unknown,
    dimensions?: ScreenDimensions
  ): ValidationResult<ActionPlan> {
    const parsed = ActionPlanSchema.safeParse(plan);

    if (!parsed.success) {
      return {
        valid: false,
        errors: parsed.error.issues.map(
          (issue) => `[Path: ${issue.path.join('.')}] ${issue.message}`
        ),
        raw: plan,
      };
    }

    const validPlan = parsed.data as ActionPlan;

    // Check each action within the plan for physical coordinate bounds
    const allErrors: string[] = [];
    validPlan.actions.forEach((act, idx) => {
      const actValidation = this.validateAction(act, dimensions);
      if (!actValidation.valid) {
        allErrors.push(
          `Action #${idx + 1} (${act.type}): ${actValidation.errors.join('; ')}`
        );
      }
    });

    if (allErrors.length > 0) {
      return {
        valid: false,
        errors: allErrors,
        raw: plan,
      };
    }

    return {
      valid: true,
      data: validPlan,
    };
  }

  /**
   * Validates an Agent Step Decision from the model.
   * Maps legacy `thought` to `rationale` seamlessly if needed.
   */
  public static validateAgentDecision(
    decision: unknown,
    dimensions?: ScreenDimensions
  ): ValidationResult<z.infer<typeof AgentStepDecisionSchema>> {
    // Normalization: if decision has `thought` but not `rationale`, copy it over
    let normalizedDecision = decision;
    if (
      decision &&
      typeof decision === 'object' &&
      'thought' in decision &&
      !('rationale' in decision)
    ) {
      normalizedDecision = {
        ...decision,
        rationale: (decision as any).thought,
      };
    }

    const parsed = AgentStepDecisionSchema.safeParse(normalizedDecision);

    if (!parsed.success) {
      return {
        valid: false,
        errors: parsed.error.issues.map(
          (issue) => `[Path: ${issue.path.join('.')}] ${issue.message}`
        ),
        raw: decision,
      };
    }

    const data = parsed.data;

    // If agent provides nextAction, validate it
    if (data.nextAction) {
      const actValidation = this.validateAction(data.nextAction, dimensions);
      if (!actValidation.valid) {
        return {
          valid: false,
          errors: actValidation.errors,
          raw: decision,
        };
      }
    } else if (!data.taskCompleted && !data.isBlocked) {
      return {
        valid: false,
        errors: [
          'Decision specifies neither taskCompleted, nor isBlocked, but omitted nextAction.',
        ],
        raw: decision,
      };
    }

    return {
      valid: true,
      data,
    };
  }
}

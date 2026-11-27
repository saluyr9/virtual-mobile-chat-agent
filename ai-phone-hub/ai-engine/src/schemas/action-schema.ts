/**
 * @file action-schema.ts
 * Strict Zod validation schemas for all AI-generated Android actions.
 * Enforces concise action rationales and structured outcomes (no private chain-of-thought).
 */

import { z } from 'zod';

export const NavButtonSchema = z.enum([
  'back',
  'home',
  'recents',
  'enter',
  'volume_up',
  'volume_down',
  'power',
]);

export const ExpectedResultSchema = z
  .object({
    type: z.enum([
      'app_opened',
      'app_closed',
      'element_visible',
      'element_gone',
      'text_present',
      'screen_changed',
      'message_sent',
      'any',
    ]),
    target: z.string().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
    description: z.string().min(1, 'Description cannot be empty'),
  })
  .strict();

// 1. Launch App Schema
export const LaunchAppParamsSchema = z
  .object({
    packageName: z
      .string()
      .min(3)
      .regex(
        /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/,
        'Must be a valid Android package name (e.g. com.google.android.youtube)'
      ),
    activityName: z.string().optional(),
    stopExisting: z.boolean().optional(),
  })
  .strict();

export const LaunchAppActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('launch_app'),
    params: LaunchAppParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(60_000).optional(),
  })
  .strict();

// 2. Close App Schema
export const CloseAppParamsSchema = z
  .object({
    packageName: z
      .string()
      .min(3)
      .regex(
        /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/,
        'Must be a valid Android package name (e.g. com.google.android.youtube)'
      ),
  })
  .strict();

export const CloseAppActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('close_app'),
    params: CloseAppParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 3. Tap Schema
export const TapParamsSchema = z
  .object({
    x: z.number().int().min(0, 'x coordinate cannot be negative'),
    y: z.number().int().min(0, 'y coordinate cannot be negative'),
    elementId: z.string().optional(),
    description: z.string().optional(),
    durationMs: z.number().int().min(10).max(5000).optional(),
  })
  .strict();

export const TapActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('tap'),
    params: TapParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 4. Swipe Schema
export const SwipeParamsSchema = z
  .object({
    startX: z.number().int().min(0),
    startY: z.number().int().min(0),
    endX: z.number().int().min(0),
    endY: z.number().int().min(0),
    durationMs: z.number().int().min(50).max(5000).optional(),
  })
  .strict();

export const SwipeActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('swipe'),
    params: SwipeParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 5. Type Text Schema
export const TypeTextParamsSchema = z
  .object({
    text: z.string().min(1, 'Typed text cannot be empty'),
    clearExisting: z.boolean().optional(),
    pressEnter: z.boolean().optional(),
    maskSensitive: z.boolean().optional(),
  })
  .strict();

export const TypeTextActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('type_text'),
    params: TypeTextParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 6. Press Nav Button Schema
export const PressNavButtonParamsSchema = z
  .object({
    button: NavButtonSchema,
  })
  .strict();

export const PressNavButtonActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('press_nav_button'),
    params: PressNavButtonParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 7. Wait Schema
export const WaitParamsSchema = z
  .object({
    durationMs: z.number().int().min(50).max(30_000),
    reason: z.string().optional(),
  })
  .strict();

export const WaitActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('wait'),
    params: WaitParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(35_000).optional(),
  })
  .strict();

// 8. Read Screen Schema
export const ReadScreenParamsSchema = z
  .object({
    targetElementText: z.string().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

export const ReadScreenActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('read_screen'),
    params: ReadScreenParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// 9. Capture Screenshot Schema
export const CaptureScreenshotParamsSchema = z
  .object({
    savePath: z.string().optional(),
    includeHierarchy: z.boolean().optional(),
  })
  .strict();

export const CaptureScreenshotActionSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('capture_screenshot'),
    params: CaptureScreenshotParamsSchema,
    description: z.string().min(1),
    rationale: z.string().optional(),
    expectedResult: ExpectedResultSchema.optional(),
    isDangerous: z.boolean().optional(),
    timeoutMs: z.number().positive().max(30_000).optional(),
  })
  .strict();

// Discriminated Union of all supported actions
export const StrictActionItemSchema = z.discriminatedUnion('type', [
  LaunchAppActionSchema,
  CloseAppActionSchema,
  TapActionSchema,
  SwipeActionSchema,
  TypeTextActionSchema,
  PressNavButtonActionSchema,
  WaitActionSchema,
  ReadScreenActionSchema,
  CaptureScreenshotActionSchema,
]);

// Action Plan Schema
export const ActionPlanSchema = z
  .object({
    planId: z.string().min(1),
    taskGoal: z.string().min(1),
    mode: z.enum(['fast', 'agent']),
    estimatedSteps: z.number().int().min(1).max(50),
    actions: z
      .array(StrictActionItemSchema)
      .min(1, 'Action plan must contain at least 1 action'),
    rationale: z.string().optional(),
    tenantId: z.string().optional(),
    deviceId: z.string().optional(),
  })
  .strict();

// Agent Step Schema (for iterative single-action choices in Agent Mode)
// Uses concise action rationale and structured results instead of private chain-of-thought.
export const AgentStepDecisionSchema = z
  .object({
    rationale: z
      .string()
      .min(1, 'Concise action rationale must be provided (1-2 sentences)'),
    thought: z.string().optional(), // Backward compatibility alias
    taskCompleted: z.boolean(),
    isBlocked: z.boolean(),
    blockReason: z.string().optional(),
    nextAction: StrictActionItemSchema.optional(),
    goalAchievedProof: z.string().optional(),
    progressPercentage: z.number().min(0).max(100).optional(),
    estimatedRemainingSteps: z.number().int().min(0).optional(),
  })
  .strict();

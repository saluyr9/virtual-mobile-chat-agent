/**
 * @file actions.ts
 * Strict action definitions for the AI Phone Hub Intelligence Engine.
 * Supports validated Android actions: launch_app, close_app, tap, swipe, type_text,
 * press_nav_button, wait, read_screen, capture_screenshot.
 */

export type ActionType =
  | 'launch_app'
  | 'close_app'
  | 'tap'
  | 'swipe'
  | 'type_text'
  | 'press_nav_button'
  | 'wait'
  | 'read_screen'
  | 'capture_screenshot';

export type NavButton =
  | 'back'
  | 'home'
  | 'recents'
  | 'enter'
  | 'volume_up'
  | 'volume_down'
  | 'power';

export interface LaunchAppParams {
  packageName: string;
  activityName?: string;
  stopExisting?: boolean;
}

export interface CloseAppParams {
  packageName: string;
}

export interface TapParams {
  x: number;
  y: number;
  elementId?: string;
  description?: string;
  durationMs?: number;
}

export interface SwipeParams {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs?: number;
}

export interface TypeTextParams {
  text: string;
  clearExisting?: boolean;
  pressEnter?: boolean;
  maskSensitive?: boolean;
}

export interface PressNavButtonParams {
  button: NavButton;
}

export interface WaitParams {
  durationMs: number;
  reason?: string;
}

export interface ReadScreenParams {
  targetElementText?: string;
  timeoutMs?: number;
}

export interface CaptureScreenshotParams {
  savePath?: string;
  includeHierarchy?: boolean;
}

export type ActionParamsMap = {
  launch_app: LaunchAppParams;
  close_app: CloseAppParams;
  tap: TapParams;
  swipe: SwipeParams;
  type_text: TypeTextParams;
  press_nav_button: PressNavButtonParams;
  wait: WaitParams;
  read_screen: ReadScreenParams;
  capture_screenshot: CaptureScreenshotParams;
};

export interface ExpectedResult {
  type:
    | 'app_opened'
    | 'app_closed'
    | 'element_visible'
    | 'element_gone'
    | 'text_present'
    | 'screen_changed'
    | 'message_sent'
    | 'any';
  target?: string;
  timeoutMs?: number;
  description: string;
}

export interface ActionItem<T extends ActionType = ActionType> {
  id: string;
  type: T;
  params: ActionParamsMap[T];
  description: string;
  rationale?: string; // Concise rationale (1-2 sentences)
  expectedResult?: ExpectedResult;
  isDangerous?: boolean;
  timeoutMs?: number;
  tenantId?: string;
  deviceId?: string;
}

export type AnyActionItem = {
  [K in ActionType]: ActionItem<K>;
}[ActionType];

export interface ActionPlan {
  planId: string;
  taskGoal: string;
  mode: 'fast' | 'agent';
  estimatedSteps: number;
  actions: AnyActionItem[];
  rationale?: string;
  tenantId?: string;
  deviceId?: string;
}

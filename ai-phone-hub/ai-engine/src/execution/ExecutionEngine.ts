/**
 * @file ExecutionEngine.ts
 * Provider-independent Android Action Execution Engine.
 * Executes validated action plans through an injected DeviceAdapterInterface,
 * handles cancellation, enforces timeouts and deadlines, triggers verification,
 * and guards against repeating dangerous actions blindly.
 */

import { AnyActionItem, ActionPlan } from '../types/actions.ts';
import { DeviceAdapterInterface } from '../types/device.ts';
import { ActionResult } from '../types/verification.ts';
import { ScreenState, ScreenChangeDiff } from '../types/observation.ts';
import { SecurityGuard } from '../security/SecurityGuard.ts';
import { VerificationEngine } from '../verification/VerificationEngine.ts';
import { ObservationEngine } from '../observation/ObservationEngine.ts';
import { ResourceManager } from '../resources/ResourceManager.ts';
import { ActionValidator } from '../actions/ActionValidator.ts';
import { ApprovalHandler } from '../types/security.ts';

export interface ExecutionOptions {
  abortSignal?: AbortSignal;
  approvalHandler?: ApprovalHandler;
  deadlineAt?: number;
  tenantId?: string;
  deviceId?: string;
  onActionStart?: (action: AnyActionItem, index: number, total: number) => void;
  onActionResult?: (result: ActionResult) => void;
}

export class ExecutionEngine {
  private device: DeviceAdapterInterface;
  private securityGuard: SecurityGuard;
  private resourceManager: ResourceManager;

  // Circuit breaker: track consecutive failure signatures to avoid repeating dangerous actions blindly
  private failureHistory: Map<string, number> = new Map();

  constructor(
    device: DeviceAdapterInterface,
    securityGuard?: SecurityGuard,
    resourceManager?: ResourceManager
  ) {
    this.device = device;
    this.securityGuard = securityGuard || new SecurityGuard();
    this.resourceManager = resourceManager || new ResourceManager();
  }

  /**
   * Executes a full action plan sequentially, halting if an action fails critically or cancellation occurs.
   */
  public async executePlan(
    plan: ActionPlan,
    options: ExecutionOptions = {}
  ): Promise<{
    completed: boolean;
    results: ActionResult[];
    stoppedAtStep?: number;
    stopReason?: string;
  }> {
    const results: ActionResult[] = [];
    const dimensions = await this.device.getScreenDimensions();

    for (let i = 0; i < plan.actions.length; i++) {
      // Check cancellation
      if (options.abortSignal?.aborted) {
        return {
          completed: false,
          results,
          stoppedAtStep: i,
          stopReason: 'Task was cancelled by user.',
        };
      }

      // Check deadline
      if (options.deadlineAt && Date.now() > options.deadlineAt) {
        return {
          completed: false,
          results,
          stoppedAtStep: i,
          stopReason: 'Task deadline elapsed.',
        };
      }

      const action = plan.actions[i];
      options.onActionStart?.(action, i, plan.actions.length);

      // Validate action bounds and structure
      const validation = ActionValidator.validateAction(action, dimensions);
      if (!validation.valid) {
        const errorResult = this.createSyntheticErrorResult(
          action,
          `Action validation failed: ${validation.errors.join('; ')}`
        );
        results.push(errorResult);
        options.onActionResult?.(errorResult);
        return {
          completed: false,
          results,
          stoppedAtStep: i,
          stopReason: `Action validation rejected action #${i + 1}`,
        };
      }

      // Check circuit breaker / repetition of dangerous failed actions
      const actionKey = `${action.type}_${JSON.stringify(action.params)}`;
      const prevFailures = this.failureHistory.get(actionKey) || 0;
      if (prevFailures >= 2) {
        const errorResult = this.createSyntheticErrorResult(
          action,
          'Circuit breaker tripped: Repeated execution of failing action halted to avoid damaging device state.'
        );
        results.push(errorResult);
        options.onActionResult?.(errorResult);
        return {
          completed: false,
          results,
          stoppedAtStep: i,
          stopReason: 'Halted: Refusing to blindly repeat failing action.',
        };
      }

      // Execute single action
      const result = await this.executeAction(action, options);
      results.push(result);
      options.onActionResult?.(result);

      if (!result.success || result.verification.status === 'FAILURE') {
        this.failureHistory.set(actionKey, prevFailures + 1);

        if (action.isDangerous || !result.success) {
          return {
            completed: false,
            results,
            stoppedAtStep: i,
            stopReason: `Step #${i + 1} (${action.description}) failed: ${
              result.error || result.verification.reason
            }`,
          };
        }
      } else {
        this.failureHistory.delete(actionKey);
      }
    }

    return {
      completed: true,
      results,
    };
  }

  /**
   * Executes a single action with before/after observations, timeout enforcement, and verification.
   */
  public async executeAction(
    action: AnyActionItem,
    options: ExecutionOptions = {}
  ): Promise<ActionResult> {
    const startTime = Date.now();

    // 1. Capture Before Observation first to allow context-aware security checks
    let beforeState: ScreenState;
    try {
      beforeState = await this.device.captureScreenState();
    } catch (err: unknown) {
      return this.createSyntheticErrorResult(
        action,
        `Failed to capture pre-action screen observation: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }

    // 2. Security Evaluation (inspects action + before screen context for sensitive UI buttons or inputs)
    const secEval = this.securityGuard.evaluateAction(action, beforeState);
    if (!secEval.allowed) {
      return this.createSyntheticErrorResult(
        action,
        `Security blocked action: ${secEval.reasons.join(', ')}`
      );
    }

    if (secEval.requiresApproval) {
      if (!options.approvalHandler) {
        return this.createSyntheticErrorResult(
          action,
          `Action requires explicit user approval (${secEval.reasons.join(
            ', '
          )}), but no approval handler was provided.`
        );
      }
      const approved = await options.approvalHandler(
        action,
        secEval.approvalPrompt || 'User approval required.',
        { tenantId: options.tenantId, deviceId: options.deviceId }
      );
      if (!approved) {
        return this.createSyntheticErrorResult(
          action,
          'User explicitly declined sensitive action.'
        );
      }
    }

    // 3. Dispatch action to Device Adapter with timeout
    const timeoutMs = action.timeoutMs || 10_000;
    let dispatchSuccess = false;
    let dispatchError: string | undefined = undefined;

    try {
      dispatchSuccess = await this.withTimeout(
        this.dispatchToDevice(action),
        timeoutMs,
        options.abortSignal
      );
    } catch (err: unknown) {
      dispatchSuccess = false;
      dispatchError = err instanceof Error ? err.message : String(err);
    }

    // Small stabilization wait for UI animations
    await this.device.wait(300);

    // 4. Capture After Observation
    let afterState: ScreenState;
    try {
      afterState = await this.device.captureScreenState();
    } catch {
      afterState = { ...beforeState, timestamp: Date.now() };
    }

    // 5. Compute Screen Difference
    const diff: ScreenChangeDiff = ObservationEngine.computeDiff(beforeState, afterState);

    // 6. Verify Outcome honestly
    const verification = VerificationEngine.verifyAction(
      action,
      beforeState,
      afterState,
      diff
    );

    this.resourceManager.recordStep();
    const duration = Date.now() - startTime;

    return {
      actionId: action.id,
      actionType: action.type,
      success: dispatchSuccess && verification.status !== 'FAILURE',
      executionDurationMs: duration,
      error: dispatchError,
      beforeObservation: beforeState,
      afterObservation: afterState,
      diff,
      verification,
      tenantId: options.tenantId,
      deviceId: options.deviceId,
    };
  }

  /**
   * Low-level dispatch to the device adapter.
   */
  private async dispatchToDevice(action: AnyActionItem): Promise<boolean> {
    switch (action.type) {
      case 'launch_app':
        return await this.device.launchApp(
          action.params.packageName,
          action.params.activityName,
          action.params.stopExisting
        );

      case 'close_app':
        return await this.device.closeApp(action.params.packageName);

      case 'tap':
        return await this.device.tap(
          action.params.x,
          action.params.y,
          action.params.durationMs
        );

      case 'swipe':
        return await this.device.swipe(
          action.params.startX,
          action.params.startY,
          action.params.endX,
          action.params.endY,
          action.params.durationMs
        );

      case 'type_text':
        return await this.device.typeText(
          action.params.text,
          action.params.clearExisting,
          action.params.pressEnter,
          action.params.maskSensitive
        );

      case 'press_nav_button':
        return await this.device.pressNavButton(action.params.button);

      case 'wait':
        await this.device.wait(action.params.durationMs);
        return true;

      case 'read_screen':
        await this.device.captureScreenState();
        return true;

      case 'capture_screenshot':
        await this.device.captureScreenshot();
        return true;

      default:
        throw new Error(`Unsupported action type: ${(action as AnyActionItem).type}`);
    }
  }

  private withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        timer = null;
        reject(new Error(`Action execution timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      const abortHandler = () => {
        if (timer) clearTimeout(timer);
        reject(new Error('Action execution cancelled by user.'));
      };

      if (signal) {
        if (signal.aborted) {
          if (timer) clearTimeout(timer);
          return reject(new Error('Action execution cancelled by user.'));
        }
        signal.addEventListener('abort', abortHandler, { once: true });
      }

      promise
        .then((res) => {
          if (timer) clearTimeout(timer);
          if (signal) signal.removeEventListener('abort', abortHandler);
          resolve(res);
        })
        .catch((err) => {
          if (timer) clearTimeout(timer);
          if (signal) signal.removeEventListener('abort', abortHandler);
          reject(err);
        });
    });
  }

  private createSyntheticErrorResult(action: AnyActionItem, error: string): ActionResult {
    return {
      actionId: action.id,
      actionType: action.type,
      success: false,
      executionDurationMs: 0,
      error,
      verification: {
        timestamp: Date.now(),
        actionId: action.id,
        status: 'FAILURE',
        confidenceScore: 1.0,
        reason: error,
        beforePackage: 'unknown',
        afterPackage: 'unknown',
        matchedCriteria: [],
        unmatchedCriteria: [error],
        screenDiffSummary: 'Action not dispatched due to pre-execution failure.',
        honestNote: 'Action aborted before reaching device adapter.',
      },
    };
  }
}

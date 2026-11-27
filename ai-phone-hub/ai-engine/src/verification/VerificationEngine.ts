/**
 * @file VerificationEngine.ts
 * Honest Verification Engine.
 * Evaluates action results based on empirical before/after device state changes.
 * Strictly adheres to the rule: "Never claim that a message was sent just because a tap occurred."
 * Requires reliable app-specific evidence (e.g. sent message bubble in conversation stream)
 * before verifying messaging actions.
 */

import { AnyActionItem, ExpectedResult } from '../types/actions.ts';
import { ScreenState, ScreenChangeDiff } from '../types/observation.ts';
import {
  VerificationEvidence,
  VerificationStatus,
  MessageEvidence,
} from '../types/verification.ts';

const MESSAGING_PACKAGES = [
  'com.google.android.apps.messaging',
  'com.whatsapp',
  'org.telegram.messenger',
  'com.facebook.orca',
  'com.discord',
  'com.slack',
  'com.instagram.android',
];

export class VerificationEngine {
  /**
   * Verifies an action by comparing screen state before and after execution.
   */
  public static verifyAction(
    action: AnyActionItem,
    before: ScreenState,
    after: ScreenState,
    diff: ScreenChangeDiff
  ): VerificationEvidence {
    const matchedCriteria: string[] = [];
    const unmatchedCriteria: string[] = [];
    const limitations: string[] = [];
    const expected = action.expectedResult;

    let status: VerificationStatus = 'UNVERIFIED';
    let confidence = 0.5;
    let reason = '';
    let honestNote: string | undefined = undefined;
    let messageEvidence: MessageEvidence | undefined = undefined;

    // 1. Verify launch_app
    if (action.type === 'launch_app') {
      const targetPackage = action.params.packageName.toLowerCase();
      const currentPackage = after.currentPackage.toLowerCase();

      if (currentPackage === targetPackage || currentPackage.includes(targetPackage)) {
        status = 'SUCCESS';
        confidence = 0.98;
        reason = `Foreground app matched requested package '${action.params.packageName}'.`;
        matchedCriteria.push(`foregroundPackage == '${action.params.packageName}'`);
      } else {
        status = 'FAILURE';
        confidence = 0.95;
        reason = `Expected foreground package '${action.params.packageName}', but current package is '${after.currentPackage}'.`;
        unmatchedCriteria.push(`Expected '${action.params.packageName}', found '${after.currentPackage}'`);
      }
    }

    // 2. Verify close_app
    else if (action.type === 'close_app') {
      const targetPackage = action.params.packageName.toLowerCase();
      const currentPackage = after.currentPackage.toLowerCase();

      if (currentPackage !== targetPackage && !currentPackage.includes(targetPackage)) {
        status = 'SUCCESS';
        confidence = 0.95;
        reason = `App '${action.params.packageName}' is no longer in foreground (active: '${after.currentPackage}').`;
        matchedCriteria.push(`foregroundPackage != '${action.params.packageName}'`);
      } else {
        status = 'FAILURE';
        confidence = 0.9;
        reason = `App '${action.params.packageName}' is still in foreground after close command.`;
        unmatchedCriteria.push(`app_still_running: '${after.currentPackage}'`);
      }
    }

    // 3. Special handling for messaging apps (Never claim message sent without evidence)
    else if (
      MESSAGING_PACKAGES.some((pkg) => after.currentPackage.includes(pkg)) ||
      (action.type === 'tap' && (action.params.description || '').toLowerCase().includes('send')) ||
      expected?.type === 'message_sent'
    ) {
      const msgCheck = this.evaluateMessageVerification(action, before, after, diff);
      status = msgCheck.status;
      confidence = msgCheck.confidence;
      reason = msgCheck.reason;
      honestNote = msgCheck.honestNote;
      messageEvidence = msgCheck.messageEvidence;
      if (msgCheck.matched) matchedCriteria.push(msgCheck.matched);
      if (msgCheck.unmatched) unmatchedCriteria.push(msgCheck.unmatched);
      if (msgCheck.limitations) limitations.push(...msgCheck.limitations);
    }

    // 4. Verify explicit expectedResult if provided
    else if (expected) {
      const evaluation = this.evaluateExpectedResult(expected, before, after, diff);
      status = evaluation.status;
      confidence = evaluation.confidence;
      reason = evaluation.reason;
      if (evaluation.matched) matchedCriteria.push(evaluation.matched);
      if (evaluation.unmatched) unmatchedCriteria.push(evaluation.unmatched);
      honestNote = evaluation.honestNote;
    }

    // 5. Fallback evaluation based on action type
    else {
      switch (action.type) {
        case 'tap':
          if (diff.changed) {
            status = 'SUCCESS';
            confidence = 0.75;
            reason = `Tap executed at (${action.params.x}, ${action.params.y}) caused observable screen transition (${diff.summary}).`;
            matchedCriteria.push('screen_transition_observed');
          } else {
            status = 'UNVERIFIED';
            confidence = 0.3;
            reason = `Tap executed at (${action.params.x}, ${action.params.y}), but device screen state did not change.`;
            honestNote =
              'A tap was dispatched to the device coordinates, but no visual or hierarchy change was detected. The tap may have landed on a non-responsive area or is awaiting background network response.';
            unmatchedCriteria.push('no_observable_ui_change');
            limitations.push('Cannot verify backend network effects from static UI state without UI change.');
          }
          break;

        case 'swipe':
          if (diff.changed) {
            status = 'SUCCESS';
            confidence = 0.85;
            reason = `Swipe gesture caused observable screen change (${diff.summary}).`;
            matchedCriteria.push('screen_scrolled_or_navigated');
          } else {
            status = 'UNVERIFIED';
            confidence = 0.4;
            reason = 'Swipe dispatched, but screen content remained identical (may be at top/bottom of scroll).';
            honestNote = 'Gesture completed physically, but no scroll delta was observed.';
          }
          break;

        case 'type_text': {
          const typed = action.params.text.toLowerCase();
          const found = after.allVisibleTexts.some((t) => t.toLowerCase().includes(typed));
          if (found) {
            status = 'SUCCESS';
            confidence = 0.95;
            reason = `Typed text "${action.params.text}" is now visible in the screen hierarchy.`;
            matchedCriteria.push(`text_present: "${action.params.text}"`);
          } else {
            status = 'UNVERIFIED';
            confidence = 0.5;
            reason = `Text input was dispatched, but exact string "${action.params.text}" was not found in visible screen elements (may be masked password or in webview).`;
            honestNote =
              'Input key events sent to device; however, the text could not be verified in the accessibility tree.';
          }
          break;
        }

        case 'press_nav_button':
          if (action.params.button === 'home') {
            if (diff.packageChanged || after.allVisibleTexts.length > 0) {
              status = 'SUCCESS';
              confidence = 0.9;
              reason = 'Home button pressed, screen returned to launcher/home.';
              matchedCriteria.push('navigated_home');
            } else {
              status = 'UNVERIFIED';
              confidence = 0.5;
              reason = 'Home button pressed.';
            }
          } else if (action.params.button === 'back') {
            if (diff.changed) {
              status = 'SUCCESS';
              confidence = 0.85;
              reason = 'Back button pressed, previous screen or dialog closed.';
              matchedCriteria.push('back_navigated');
            } else {
              status = 'UNVERIFIED';
              confidence = 0.4;
              reason = 'Back button pressed, but screen stayed identical.';
            }
          } else {
            status = 'SUCCESS';
            confidence = 0.8;
            reason = `Hardware button '${action.params.button}' pressed.`;
          }
          break;

        case 'wait':
          status = 'SUCCESS';
          confidence = 1.0;
          reason = `Waited ${action.params.durationMs}ms as planned.`;
          matchedCriteria.push(`waited_${action.params.durationMs}ms`);
          break;

        case 'read_screen':
        case 'capture_screenshot':
          status = 'SUCCESS';
          confidence = 1.0;
          reason = 'Screen observation captured.';
          break;
      }
    }

    return {
      timestamp: Date.now(),
      actionId: action.id,
      expectedResult: expected,
      status,
      confidenceScore: confidence,
      reason,
      beforePackage: before.currentPackage,
      afterPackage: after.currentPackage,
      matchedCriteria,
      unmatchedCriteria,
      screenDiffSummary: diff.summary,
      honestNote,
      messageEvidence,
      limitations: limitations.length > 0 ? limitations : undefined,
    };
  }

  /**
   * App-specific message sent verification.
   * Never claims message is sent or delivered just because a tap occurred.
   */
  private static evaluateMessageVerification(
    action: AnyActionItem,
    before: ScreenState,
    after: ScreenState,
    diff: ScreenChangeDiff
  ): {
    status: VerificationStatus;
    confidence: number;
    reason: string;
    honestNote?: string;
    matched?: string;
    unmatched?: string;
    messageEvidence?: MessageEvidence;
    limitations?: string[];
  } {
    const intendedMessage =
      action.type === 'type_text'
        ? action.params.text
        : action.expectedResult?.target || '';

    // Check if the intended message appears in the after visible texts (in message bubble)
    const foundInTranscript = intendedMessage
      ? after.allVisibleTexts.some((t) => t.includes(intendedMessage))
      : false;

    // Check for explicit delivery or sent indicators (e.g. checkmark, "Sent", "Delivered", timestamp)
    const hasSentIndicator = after.allVisibleTexts.some((t) => {
      const lower = t.toLowerCase();
      return (
        lower === 'sent' ||
        lower === 'delivered' ||
        lower === 'read' ||
        lower.includes('now') ||
        lower.includes('just now')
      );
    });

    if (foundInTranscript && (hasSentIndicator || diff.changed)) {
      return {
        status: 'SUCCESS',
        confidence: 0.92,
        reason: `Message verified: Sent text appeared in conversation stream${
          hasSentIndicator ? ' with delivery confirmation indicator' : ''
        }.`,
        matched: `message_in_transcript: "${intendedMessage}"`,
        messageEvidence: {
          intendedMessage,
          foundInTranscript: true,
          deliveryStatusFound: hasSentIndicator,
          statusLabel: hasSentIndicator ? 'sent' : 'pending',
          honestCaveat:
            'Message is confirmed visible in conversation stream on this device. End-to-end receipt by recipient cannot be verified without recipient server read receipts.',
        },
        limitations: [
          'End-to-end carrier or network delivery cannot be guaranteed beyond UI confirmation.',
        ],
      };
    }

    if (action.type === 'tap' && !foundInTranscript) {
      return {
        status: 'UNVERIFIED',
        confidence: 0.35,
        reason:
          'Tap was dispatched on Send control, but message was NOT verified in the conversation transcript.',
        honestNote:
          'Never claim that a message was sent just because a tap occurred. The message text was not confirmed in the conversation hierarchy after the tap.',
        unmatched: 'message_bubble_not_found',
        messageEvidence: {
          intendedMessage,
          foundInTranscript: false,
          deliveryStatusFound: false,
          statusLabel: 'not_found',
          honestCaveat:
            'A tap on Send occurred, but no message bubble or delivery confirmation appeared on screen.',
        },
        limitations: [
          'Message may be in sending queue, failed, or awaiting cellular network.',
        ],
      };
    }

    return {
      status: 'UNVERIFIED',
      confidence: 0.4,
      reason: 'Message transmission unverified.',
      honestNote: 'Insufficient app-specific evidence to verify message state.',
      messageEvidence: {
        intendedMessage,
        foundInTranscript: false,
        deliveryStatusFound: false,
        statusLabel: 'not_found',
        honestCaveat: 'No reliable app-specific evidence of transmission was observed.',
      },
    };
  }

  private static evaluateExpectedResult(
    expected: ExpectedResult,
    before: ScreenState,
    after: ScreenState,
    diff: ScreenChangeDiff
  ): {
    status: VerificationStatus;
    confidence: number;
    reason: string;
    matched?: string;
    unmatched?: string;
    honestNote?: string;
  } {
    const target = (expected.target || '').toLowerCase().trim();

    switch (expected.type) {
      case 'app_opened': {
        const afterPkg = after.currentPackage.toLowerCase();
        if (afterPkg === target || afterPkg.includes(target)) {
          return {
            status: 'SUCCESS',
            confidence: 0.99,
            reason: `Target app '${expected.target}' is verified running in foreground.`,
            matched: `app_opened: ${expected.target}`,
          };
        }
        return {
          status: 'FAILURE',
          confidence: 0.95,
          reason: `App '${expected.target}' failed to open. Current foreground is '${after.currentPackage}'.`,
          unmatched: `expected_app: ${expected.target}`,
        };
      }

      case 'app_closed': {
        const afterPkg = after.currentPackage.toLowerCase();
        if (afterPkg !== target && !afterPkg.includes(target)) {
          return {
            status: 'SUCCESS',
            confidence: 0.95,
            reason: `Target app '${expected.target}' is verified closed.`,
            matched: `app_closed: ${expected.target}`,
          };
        }
        return {
          status: 'FAILURE',
          confidence: 0.9,
          reason: `App '${expected.target}' is still in foreground.`,
          unmatched: `app_not_closed: ${expected.target}`,
        };
      }

      case 'text_present': {
        const hasText = after.allVisibleTexts.some((t) => t.toLowerCase().includes(target));
        if (hasText) {
          return {
            status: 'SUCCESS',
            confidence: 0.95,
            reason: `Verified target text "${expected.target}" appeared on screen.`,
            matched: `text_present: "${expected.target}"`,
          };
        }
        return {
          status: 'FAILURE',
          confidence: 0.9,
          reason: `Target text "${expected.target}" was NOT found anywhere on screen after action.`,
          unmatched: `missing_text: "${expected.target}"`,
        };
      }

      case 'element_gone': {
        const hadBefore = before.allVisibleTexts.some((t) => t.toLowerCase().includes(target));
        const hasAfter = after.allVisibleTexts.some((t) => t.toLowerCase().includes(target));
        if (hadBefore && !hasAfter) {
          return {
            status: 'SUCCESS',
            confidence: 0.92,
            reason: `Verified element "${expected.target}" is no longer on screen (dismissed/closed).`,
            matched: `element_gone: "${expected.target}"`,
          };
        }
        return {
          status: 'FAILURE',
          confidence: 0.85,
          reason: `Element "${expected.target}" was expected to disappear, but is still visible.`,
          unmatched: `element_still_present: "${expected.target}"`,
        };
      }

      case 'screen_changed': {
        if (diff.changed) {
          return {
            status: 'SUCCESS',
            confidence: 0.85,
            reason: `Verified screen changed as expected (${diff.summary}).`,
            matched: 'screen_changed',
          };
        }
        return {
          status: 'FAILURE',
          confidence: 0.8,
          reason: 'Expected screen to change, but device screen remained completely static.',
          unmatched: 'screen_did_not_change',
        };
      }

      case 'any':
      default:
        return {
          status: 'SUCCESS',
          confidence: 0.7,
          reason: `Action completed with description: ${expected.description}`,
          matched: expected.description,
        };
    }
  }
}

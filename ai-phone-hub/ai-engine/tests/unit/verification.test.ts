/**
 * @file verification.test.ts
 * Tests VerificationEngine honest reporting:
 * - SUCCESS when expected result criteria are verifiably met
 * - FAILURE when target text/app is absent
 * - UNVERIFIED when tap occurred without observable UI change
 * - Enforces the invariant: "Never claim that a message was sent just because a tap occurred."
 */

import { VerificationEngine } from '../../src/verification/VerificationEngine.ts';
import { ObservationEngine } from '../../src/observation/ObservationEngine.ts';
import { ScreenState } from '../../src/types/observation.ts';
import { AnyActionItem } from '../../src/types/actions.ts';

export async function runVerificationTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const baseScreen: ScreenState = {
    timestamp: Date.now(),
    currentPackage: 'com.google.android.apps.messaging',
    currentActivity: '.ui.ConversationActivity',
    dimensions: { width: 1080, height: 2400 },
    allVisibleTexts: ['Chat with Alice', 'Type a message', 'Send'],
    elements: [
      {
        id: 'send_btn',
        text: 'Send',
        bounds: { left: 900, top: 2200, right: 1040, bottom: 2350, centerX: 970, centerY: 2275 },
        clickable: true,
        visible: true,
      },
    ],
    hasVisionSupport: false,
  };

  // Test 1: Honest reporting on blind tap: Status must be UNVERIFIED if screen did not change
  try {
    const tapSendAction: AnyActionItem = {
      id: 'act_tap_send',
      type: 'tap',
      params: { x: 970, y: 2275, description: 'Tap Send button' },
      description: 'Tap Send button to send message',
      // Notice: No verifiable expectation attached to check the sent bubble
    };

    // Screen state after tap is identical (e.g. still sending or unchanged)
    const afterScreenIdentical: ScreenState = {
      ...baseScreen,
      timestamp: Date.now() + 100,
    };

    const diff = ObservationEngine.computeDiff(baseScreen, afterScreenIdentical);
    const verification = VerificationEngine.verifyAction(
      tapSendAction,
      baseScreen,
      afterScreenIdentical,
      diff
    );

    // CRITICAL: Must be UNVERIFIED, NOT SUCCESS!
    if (verification.status !== 'UNVERIFIED') {
      throw new Error(
        `Expected status UNVERIFIED because no screen change proved message was sent, got: ${verification.status}`
      );
    }
    if (
      !verification.honestNote?.includes('no visual or hierarchy change') &&
      !verification.honestNote?.includes('Never claim that a message was sent')
    ) {
      throw new Error(`Expected honest note explaining unverified state, got: ${verification.honestNote}`);
    }

    results.push({
      name: 'VerificationEngine: Honestly marks blind tap as UNVERIFIED when UI did not react',
      passed: true,
    });
  } catch (err: any) {
    results.push({
      name: 'VerificationEngine: Honestly marks blind tap as UNVERIFIED when UI did not react',
      passed: false,
      error: err.message,
    });
  }

  // Test 2: Status is SUCCESS when expected text is verifiably present in afterObservation
  try {
    const actionWithExpectation: AnyActionItem = {
      id: 'act_type',
      type: 'type_text',
      params: { text: 'Hello Alice!' },
      description: 'Type greeting',
      expectedResult: {
        type: 'text_present',
        target: 'Hello Alice!',
        description: 'Typed text is present',
      },
    };

    const afterScreenWithText: ScreenState = {
      ...baseScreen,
      allVisibleTexts: [...baseScreen.allVisibleTexts, 'Hello Alice!'],
      timestamp: Date.now() + 200,
    };

    const diff = ObservationEngine.computeDiff(baseScreen, afterScreenWithText);
    const verification = VerificationEngine.verifyAction(
      actionWithExpectation,
      baseScreen,
      afterScreenWithText,
      diff
    );

    if (verification.status !== 'SUCCESS') {
      throw new Error(`Expected status SUCCESS, got: ${verification.status}`);
    }
    if (verification.confidenceScore < 0.9) {
      throw new Error(`Expected high confidence score, got: ${verification.confidenceScore}`);
    }

    results.push({
      name: 'VerificationEngine: Confirms SUCCESS with high confidence when target text is verified',
      passed: true,
    });
  } catch (err: any) {
    results.push({
      name: 'VerificationEngine: Confirms SUCCESS with high confidence when target text is verified',
      passed: false,
      error: err.message,
    });
  }

  // Test 3: Status is FAILURE when expected app fails to open
  try {
    const actionOpenYT: AnyActionItem = {
      id: 'act_open_yt',
      type: 'launch_app',
      params: { packageName: 'com.google.android.youtube' },
      description: 'Open YouTube',
      expectedResult: {
        type: 'app_opened',
        target: 'com.google.android.youtube',
        description: 'YouTube is open',
      },
    };

    // But foreground app remained messaging
    const diff = ObservationEngine.computeDiff(baseScreen, baseScreen);
    const verification = VerificationEngine.verifyAction(
      actionOpenYT,
      baseScreen,
      baseScreen,
      diff
    );

    if (verification.status !== 'FAILURE') {
      throw new Error(`Expected status FAILURE, got ${verification.status}`);
    }
    if (!verification.unmatchedCriteria.length) {
      throw new Error('Expected unmatched criteria to record failure reason');
    }

    results.push({
      name: 'VerificationEngine: Reports FAILURE when expected app is absent from foreground',
      passed: true,
    });
  } catch (err: any) {
    results.push({
      name: 'VerificationEngine: Reports FAILURE when expected app is absent from foreground',
      passed: false,
      error: err.message,
    });
  }

  // Test 4: Message sent verification requires visible message bubble or delivery confirmation
  try {
    const tapSendInMessaging: AnyActionItem = {
      id: 'act_send_tap',
      type: 'tap',
      params: { x: 970, y: 2275, description: 'Tap Send' },
      description: 'Tap Send to send chat message',
      expectedResult: {
        type: 'message_sent',
        target: 'Dinner at 7pm?',
        description: 'Verify message sent',
      },
    };

    // Case A: Screen after tap did not get the message bubble
    const afterNoBubble: ScreenState = {
      ...baseScreen,
      allVisibleTexts: ['Chat with Alice', 'Type a message', 'Send'],
    };
    const diffNoBubble = ObservationEngine.computeDiff(baseScreen, afterNoBubble);
    const unverifiedResult = VerificationEngine.verifyAction(
      tapSendInMessaging,
      baseScreen,
      afterNoBubble,
      diffNoBubble
    );

    if (unverifiedResult.status !== 'UNVERIFIED') {
      throw new Error(`Expected status UNVERIFIED without sent bubble, got: ${unverifiedResult.status}`);
    }
    if (!unverifiedResult.honestNote?.includes('Never claim that a message was sent')) {
      throw new Error('Expected honestNote explaining messaging invariant');
    }

    // Case B: Sent message bubble appeared in conversation transcript
    const afterWithBubble: ScreenState = {
      ...baseScreen,
      allVisibleTexts: ['Chat with Alice', 'Dinner at 7pm?', 'Sent', 'Type a message'],
    };
    const diffWithBubble = ObservationEngine.computeDiff(baseScreen, afterWithBubble);
    const verifiedResult = VerificationEngine.verifyAction(
      tapSendInMessaging,
      baseScreen,
      afterWithBubble,
      diffWithBubble
    );

    if (verifiedResult.status !== 'SUCCESS') {
      throw new Error(`Expected SUCCESS when bubble is visible in transcript, got: ${verifiedResult.status}`);
    }
    if (!verifiedResult.messageEvidence?.foundInTranscript) {
      throw new Error('Expected messageEvidence.foundInTranscript to be true');
    }

    results.push({
      name: 'VerificationEngine: Strictly enforces reliable app-specific evidence for message sending',
      passed: true,
    });
  } catch (err: any) {
    results.push({
      name: 'VerificationEngine: Strictly enforces reliable app-specific evidence for message sending',
      passed: false,
      error: err.message,
    });
  }

  return results;
}

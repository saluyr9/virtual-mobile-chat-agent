/**
 * @file visual-observation.test.ts
 * Unit tests for visual screenshot observation, multimodal message building,
 * and vision capability verification.
 */

import { ObservationEngine } from '../../src/observation/ObservationEngine.ts';
import { AnthropicProvider } from '../../src/providers/AnthropicProvider.ts';
import { ScreenState } from '../../src/types/observation.ts';

export async function runVisualObservationTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  // Test 1: AnthropicProvider identifies vision-capable models
  try {
    const provider = new AnthropicProvider({ defaultModel: 'claude-3-5-sonnet-20241022' });
    if (!provider.hasVisionSupport()) {
      throw new Error('Expected claude-3-5-sonnet to be detected as vision-capable');
    }

    if (!provider.hasVisionSupport('claude-3-7-sonnet-20250219')) {
      throw new Error('Expected claude-3-7-sonnet to be detected as vision-capable');
    }

    if (provider.hasVisionSupport('text-only-legacy-model')) {
      throw new Error('Expected non-vision model to return false');
    }

    results.push({ name: 'VisualObservation: Correctly identifies vision-capable Anthropic models', passed: true });
  } catch (err: any) {
    results.push({ name: 'VisualObservation: Correctly identifies vision-capable Anthropic models', passed: false, error: err.message });
  }

  // Test 2: ObservationEngine identifies interactive elements by visual coordinates
  try {
    const testScreen: ScreenState = {
      timestamp: Date.now(),
      currentPackage: 'com.example.app',
      dimensions: { width: 1080, height: 2400 },
      allVisibleTexts: ['Login', 'Cancel'],
      elements: [
        {
          id: 'btn_login',
          text: 'Login',
          bounds: { left: 100, top: 500, right: 400, bottom: 600, centerX: 250, centerY: 550 },
          clickable: true,
          visible: true,
        },
        {
          id: 'btn_cancel',
          text: 'Cancel',
          bounds: { left: 450, top: 500, right: 750, bottom: 600, centerX: 600, centerY: 550 },
          clickable: true,
          visible: true,
        },
      ],
      hasVisionSupport: true,
    };

    const found = ObservationEngine.findElementAtCoordinates(testScreen.elements, 250, 550);
    if (!found || found.id !== 'btn_login') {
      throw new Error(`Expected to find btn_login at (250, 550), found: ${found?.id}`);
    }

    results.push({ name: 'VisualObservation: Finds interactive elements matching touch coordinates', passed: true });
  } catch (err: any) {
    results.push({ name: 'VisualObservation: Finds interactive elements matching touch coordinates', passed: false, error: err.message });
  }

  // Test 3: Screen change diff detects visual layout shifts
  try {
    const before: ScreenState = {
      timestamp: Date.now(),
      currentPackage: 'com.example.app',
      dimensions: { width: 1080, height: 2400 },
      allVisibleTexts: ['Item A'],
      elements: [
        {
          id: 'item_1',
          text: 'Item A',
          bounds: { left: 50, top: 100, right: 500, bottom: 200, centerX: 275, centerY: 150 },
          clickable: true,
          visible: true,
        },
      ],
      hasVisionSupport: false,
    };

    const afterShifted: ScreenState = {
      ...before,
      elements: [
        {
          id: 'item_1',
          text: 'Item A',
          bounds: { left: 50, top: 300, right: 500, bottom: 400, centerX: 275, centerY: 350 }, // Shifted down
          clickable: true,
          visible: true,
        },
      ],
      timestamp: Date.now() + 100,
    };

    const diff = ObservationEngine.computeDiff(before, afterShifted);
    if (!diff.changed) {
      throw new Error('Expected diff to detect layout shift');
    }
    if ((diff.layoutShiftScore || 0) <= 0) {
      throw new Error('Expected layoutShiftScore > 0');
    }

    results.push({ name: 'VisualObservation: Detects element layout shifts and coordinate changes', passed: true });
  } catch (err: any) {
    results.push({ name: 'VisualObservation: Detects element layout shifts and coordinate changes', passed: false, error: err.message });
  }

  return results;
}

> **Merged-project note (2026-10-30):** This engine is already included in the AI Phone Hub repository. Do not copy `src/` into a second folder or use the generic adapter examples below. The active integration is `../ai-engine/runtime.mjs` plus `../ai-engine/phone-hub-device-adapter.mjs`; enable it with root `.env` setting `INTELLIGENCE_ENGINE_ENABLED=1` after `npm install`. The root README and `../MERGE_REPORT.md` describe the actual integration and current limitations.

# Integration Contract — AI Phone Hub Integration

This document defines the exact contract between your existing **AI Phone Hub** and this **Standalone AI Intelligence Engine**.

---

## 1. What Files to Copy

To incorporate this engine into your existing AI Phone Hub repository, copy the `/engine/src` directory:

```
your-ai-phone-hub/
├── src/
│   ├── adb/                    <-- Your existing ADB wrapper
│   ├── tasks/                  <-- Your existing task system
│   └── ai-engine/              <-- COPY engine/src HERE
│       ├── actions/
│       ├── device/
│       ├── execution/
│       ├── modes/
│       ├── observation/
│       ├── planner/
│       ├── providers/
│       ├── resources/
│       ├── schemas/
│       ├── security/
│       ├── types/
│       ├── verification/
│       └── index.ts
```

---

## 2. The Required Device Contract: `DeviceAdapterInterface`

Your existing ADB wrapper must implement this single TypeScript interface:

```typescript
// Located at: src/ai-engine/types/device.ts

import { ScreenDimensions, ScreenState } from '../types/observation';
import { NavButton } from '../types/actions';

export interface DeviceAdapterInterface {
  /** Return the device serial or ID (e.g. 'emulator-5554' or '192.168.1.50:5555') */
  getDeviceId(): Promise<string>;

  /** Return screen dimensions in pixels */
  getScreenDimensions(): Promise<ScreenDimensions>;

  /**
   * Capture full screen state: active package name, visible texts, and UI elements.
   * hierarchy can be dumped via 'adb shell uiautomator dump'.
   */
  captureScreenState(options?: { captureScreenshot?: boolean }): Promise<ScreenState>;

  /** Launch app by package name (e.g. via 'adb shell monkey -p <pkg> -c ... 1' or 'adb shell am start') */
  launchApp(packageName: string, activityName?: string, stopExisting?: boolean): Promise<boolean>;

  /** Dispatch tap event (e.g. 'adb shell input tap <x> <y>') */
  tap(x: number, y: number, durationMs?: number): Promise<boolean>;

  /** Dispatch swipe gesture (e.g. 'adb shell input swipe <x1> <y1> <x2> <y2> <duration>') */
  swipe(startX: number, startY: number, endX: number, endY: number, durationMs?: number): Promise<boolean>;

  /** Type text into currently focused view (e.g. 'adb shell input text <escaped_text>') */
  typeText(text: string, clearExisting?: boolean, pressEnter?: boolean): Promise<boolean>;

  /** Press Android key (e.g. 'adb shell input keyevent 3' for HOME, '4' for BACK) */
  pressNavButton(button: NavButton): Promise<boolean>;

  /** Sleep for durationMs */
  wait(durationMs: number): Promise<void>;

  /** Optional raw screenshot capture (e.g. via 'adb exec-out screencap -p') */
  captureScreenshot(): Promise<{ base64: string; format: 'png' | 'jpeg'; width: number; height: number }>;

  /** Return currently active package and activity (e.g. from 'dumpsys window | grep mCurrentFocus') */
  getCurrentForegroundApp(): Promise<{ packageName: string; activityName?: string }>;
}
```

---

## 3. Reference Implementation: Connecting to Your Existing ADB Wrapper

Here is a ready-to-use adapter pattern you can paste into your project to bridge your existing ADB command executor to the engine:

```typescript
import {
  DeviceAdapterInterface,
  ScreenDimensions,
  ScreenState,
  NavButton,
  UIElement
} from './ai-engine';

// Import your existing ADB runner here:
// import { adbExec, adbShell } from '../adb/adb-client';

export class ExistingPhoneHubAdbAdapter implements DeviceAdapterInterface {
  private deviceSerial: string;
  private dimensions: ScreenDimensions = { width: 1080, height: 2400 };

  constructor(deviceSerial: string) {
    this.deviceSerial = deviceSerial;
  }

  async getDeviceId(): Promise<string> {
    return this.deviceSerial;
  }

  async getScreenDimensions(): Promise<ScreenDimensions> {
    // Or query via: adb shell wm size
    return this.dimensions;
  }

  async launchApp(packageName: string, activityName?: string): Promise<boolean> {
    if (activityName) {
      await yourAdbShell(this.deviceSerial, `am start -n ${packageName}/${activityName}`);
    } else {
      await yourAdbShell(this.deviceSerial, `monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`);
    }
    return true;
  }

  async tap(x: number, y: number): Promise<boolean> {
    await yourAdbShell(this.deviceSerial, `input tap ${x} ${y}`);
    return true;
  }

  async swipe(startX: number, startY: number, endX: number, endY: number, durationMs = 300): Promise<boolean> {
    await yourAdbShell(this.deviceSerial, `input swipe ${startX} ${startY} ${endX} ${endY} ${durationMs}`);
    return true;
  }

  async typeText(text: string, clearExisting?: boolean, pressEnter?: boolean): Promise<boolean> {
    const escaped = text.replace(/"/g, '\\"').replace(/ /g, '%s');
    await yourAdbShell(this.deviceSerial, `input text "${escaped}"`);
    if (pressEnter) {
      await yourAdbShell(this.deviceSerial, `input keyevent 66`);
    }
    return true;
  }

  async pressNavButton(button: NavButton): Promise<boolean> {
    const keyMap: Record<NavButton, number> = {
      home: 3,
      back: 4,
      recents: 187,
      enter: 66,
      volume_up: 24,
      volume_down: 25,
      power: 26,
    };
    const keycode = keyMap[button];
    if (keycode) {
      await yourAdbShell(this.deviceSerial, `input keyevent ${keycode}`);
    }
    return true;
  }

  async wait(durationMs: number): Promise<void> {
    await new Promise((r) => setTimeout(r, durationMs));
  }

  async captureScreenState(): Promise<ScreenState> {
    // Run 'adb shell dumpsys window displays' to get current package
    const fg = await this.getCurrentForegroundApp();

    // Dump UI hierarchy via uiautomator
    // adb shell uiautomator dump /data/local/tmp/uidump.xml
    // parse XML nodes into UIElement[]
    const elements: UIElement[] = []; // Parsed elements
    const visibleTexts: string[] = []; // Extracted text

    return {
      timestamp: Date.now(),
      currentPackage: fg.packageName,
      currentActivity: fg.activityName,
      dimensions: this.dimensions,
      allVisibleTexts: visibleTexts,
      elements: elements,
      hasVisionSupport: false,
    };
  }

  async getCurrentForegroundApp(): Promise<{ packageName: string; activityName?: string }> {
    const output = await yourAdbShell(this.deviceSerial, `dumpsys window | grep -E "mCurrentFocus"`);
    // Parse package name from string e.g. "mCurrentFocus=Window{... u0 com.google.android.youtube/...}"
    const match = output.match(/([a-zA-Z0-9_\.]+)\/([a-zA-Z0-9_\.]+)/);
    return {
      packageName: match ? match[1] : 'unknown',
      activityName: match ? match[2] : undefined,
    };
  }

  async captureScreenshot(): Promise<{ base64: string; format: 'png'; width: number; height: number }> {
    // adb exec-out screencap -p
    return {
      base64: '',
      format: 'png',
      width: this.dimensions.width,
      height: this.dimensions.height,
    };
  }
}
```

---

## 4. Connecting to Your Existing Task System

In your task worker or task orchestrator:

```typescript
import {
  CommandInterpreter,
  AnthropicProvider,
  SecurityGuard,
  ResourceManager
} from './ai-engine';
import { ExistingPhoneHubAdbAdapter } from './ExistingPhoneHubAdbAdapter';

// Instantiate when task starts:
const adbAdapter = new ExistingPhoneHubAdbAdapter(task.deviceSerial);
const aiProvider = new AnthropicProvider({
  apiKey: process.env.ANTHROPIC_API_KEY,
  defaultModel: 'claude-3-5-sonnet-20241022',
});

const engine = new CommandInterpreter(aiProvider, adbAdapter);

// Run the user's task:
const outcome = await engine.executeCommand(task.instruction, {
  mode: 'auto', // Auto-chooses Fast Mode vs Agent Mode
  approvalHandler: async (action, prompt) => {
    // Forward sensitive action approval prompt to your dashboard UI / websocket
    return await promptUserOnDashboard(prompt);
  },
  onActionStart: (action, step, total) => {
    // Notify your task system
    task.updateProgress(`Step ${step}/${total}: ${action.description}`);
  },
  onActionResult: (result) => {
    // Log verification evidence in your database
    task.logActionResult(result.actionType, result.verification.status, result.verification.reason);
  }
});

// Update task completion in your database:
task.complete({
  success: outcome.success,
  summary: outcome.summary,
  tokensUsed: outcome.usage.totalTokens,
  history: outcome.results,
});
```

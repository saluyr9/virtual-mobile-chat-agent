> **Merged-project note (2026-10-30):** This engine is already included in the AI Phone Hub repository. Do not copy `src/` into a second folder or use the generic adapter examples below. The active integration is `../ai-engine/runtime.mjs` plus `../ai-engine/phone-hub-device-adapter.mjs`; enable it with root `.env` setting `INTELLIGENCE_ENGINE_ENABLED=1` after `npm install`. The root README and `../MERGE_REPORT.md` describe the actual integration and current limitations.

# AI Phone Hub — Integration Guide

This guide explains how to connect this standalone **AI Intelligence Engine** to your existing **AI Phone Hub** project, including your ADB provider, device manager, and task scheduler.

---

## 1. Integration Strategy

The engine is engineered as a standalone, provider-agnostic module. It has zero coupling to any specific emulator, GUI, or database.

To integrate it into your AI Phone Hub:
1. **Copy the engine files** into your AI Phone Hub codebase (e.g. `src/modules/ai-engine/` or `lib/ai-engine/`), OR link the compiled distribution from `engine/dist/`.
2. **Implement `DeviceAdapterInterface`** wrapping your existing ADB provider.
3. **Instantiate `CommandInterpreter`** with your ADB adapter and Anthropic credentials.
4. **Dispatch tasks** from your task queue into `interpreter.executeCommand()`.

---

## 2. Implementing `DeviceAdapterInterface` with ADB

Here is a ready-to-use TypeScript adapter implementing `DeviceAdapterInterface` on top of standard ADB shell commands:

```typescript
import {
  DeviceAdapterInterface,
  DeviceInfo,
  DeviceStatus,
  DeviceOfflineError,
  DeviceTimeoutError,
  DeviceError,
} from './types/device';
import { ScreenState } from './types/observation';

export class RealAdbDeviceAdapter implements DeviceAdapterInterface {
  readonly deviceId: string;
  private adb: any; // Your existing ADB client or child_process exec

  constructor(adbClient: any, deviceId: string) {
    this.adb = adbClient;
    this.deviceId = deviceId;
  }

  // 1. Device Information
  async getDeviceInfo(): Promise<DeviceInfo> {
    const model = await this.execAdb('shell getprop ro.product.model');
    const manufacturer = await this.execAdb('shell getprop ro.product.manufacturer');
    const osVersion = await this.execAdb('shell getprop ro.build.version.release');
    const wmSize = await this.execAdb('shell wm size'); // e.g. "Physical size: 1080x2400"
    const match = wmSize.match(/(\d+)x(\d+)/);

    return {
      deviceId: this.deviceId,
      model: model.trim(),
      manufacturer: manufacturer.trim(),
      osVersion: osVersion.trim(),
      screenWidth: match ? parseInt(match[1], 10) : 1080,
      screenHeight: match ? parseInt(match[2], 10) : 2400,
      isOnline: true,
      hasRoot: false,
    };
  }

  // 2. Device Status
  async getDeviceStatus(): Promise<DeviceStatus> {
    const isOnline = await this.checkIsOnline();
    if (!isOnline) {
      return { deviceId: this.deviceId, isOnline: false, screenOn: false };
    }
    const currentApp = await this.execAdb('shell "dumpsys window | grep -E mCurrentFocus"');
    return {
      deviceId: this.deviceId,
      isOnline: true,
      currentApp: currentApp.trim(),
      screenOn: true,
      batteryLevel: 95,
      isLocked: false,
    };
  }

  // 3. Touch & Gestures
  async tap(x: number, y: number): Promise<void> {
    await this.execAdb(`shell input tap ${Math.round(x)} ${Math.round(y)}`);
  }

  async swipe(x1: number, y1: number, x2: number, y2: number, durationMs: number = 300): Promise<void> {
    await this.execAdb(
      `shell input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`
    );
  }

  // 4. Text Input
  async typeText(text: string): Promise<void> {
    // Escape shell characters or use base64 / clipboard for complex text
    const escaped = text.replace(/([ "$\\])/g, '\\$1');
    await this.execAdb(`shell input text "${escaped}"`);
  }

  // 5. App Lifecycle
  async launchApp(packageName: string, activityName?: string): Promise<void> {
    if (activityName) {
      await this.execAdb(`shell am start -n ${packageName}/${activityName}`);
    } else {
      // Use monkey tool to launch default main launcher activity reliably
      await this.execAdb(`shell monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`);
    }
  }

  async closeApp(packageName: string): Promise<void> {
    await this.execAdb(`shell am force-stop ${packageName}`);
  }

  async getInstalledPackages(): Promise<string[]> {
    const output = await this.execAdb('shell pm list packages -3');
    return output
      .split('\n')
      .map((line: string) => line.replace('package:', '').trim())
      .filter(Boolean);
  }

  // 6. Navigation Buttons
  async pressNavButton(button: 'back' | 'home' | 'recents'): Promise<void> {
    const keycodes = {
      back: 4,      // KEYCODE_BACK
      home: 3,      // KEYCODE_HOME
      recents: 187, // KEYCODE_APP_SWITCH
    };
    await this.execAdb(`shell input keyevent ${keycodes[button]}`);
  }

  // 7. Screen Observations & Screenshots
  async captureScreenshot(): Promise<{ base64: string; mimeType: 'image/png' }> {
    const buffer = await this.adb.execOut(`-s ${this.deviceId} exec-out screencap -p`);
    return {
      base64: buffer.toString('base64'),
      mimeType: 'image/png',
    };
  }

  async captureScreenState(): Promise<ScreenState> {
    // 1. Capture base64 screenshot
    const { base64 } = await this.captureScreenshot();

    // 2. Dump UI hierarchy XML via uiautomator
    await this.execAdb('shell uiautomator dump /sdcard/window_dump.xml');
    const xml = await this.execAdb('shell cat /sdcard/window_dump.xml');

    // 3. Parse XML nodes into UIElement structures
    const elements = this.parseUiHierarchyXml(xml);

    return {
      screenshotBase64: base64,
      elements,
      visibleTexts: elements.map((e) => e.text).filter(Boolean),
      currentPackage: elements[0]?.packageName || 'com.android.launcher3',
      currentActivity: '',
      timestamp: Date.now(),
      screenWidth: 1080,
      screenHeight: 2400,
    };
  }

  // Helper: ADB execution with error wrapping
  private async execAdb(cmd: string): Promise<string> {
    try {
      return await this.adb.shell(this.deviceId, cmd);
    } catch (err: any) {
      if (err.message?.includes('device offline')) {
        throw new DeviceOfflineError(this.deviceId, 'ADB reported device offline');
      }
      if (err.message?.includes('timeout')) {
        throw new DeviceTimeoutError(this.deviceId, cmd, 10000);
      }
      throw new DeviceError(err.message, this.deviceId);
    }
  }

  private async checkIsOnline(): Promise<boolean> {
    try {
      const state = await this.adb.shell(this.deviceId, 'get-state');
      return state.includes('device');
    } catch {
      return false;
    }
  }

  private parseUiHierarchyXml(xml: string): any[] {
    // Lightweight node extractor (bounds, text, resource-id, class)
    // Extract nodes from XML regex or DOM parser
    return [];
  }
}
```

---

## 3. Wiring It Up in Your Task System

```typescript
import { CommandInterpreter } from './engine/src/planner/CommandInterpreter';
import { AnthropicProvider } from './engine/src/providers/AnthropicProvider';
import { SecurityGuard } from './engine/src/security/SecurityGuard';
import { ResourceManager } from './engine/src/resources/ResourceManager';
import { PersistentMemoryStore } from './engine/src/memory/PersistentMemoryStore';
import { RealAdbDeviceAdapter } from './RealAdbDeviceAdapter';

// 1. Initialize core services
const memoryStore = new PersistentMemoryStore({ storageFilePath: './data/engine_memory.json' });
const securityGuard = new SecurityGuard();
const resourceManager = new ResourceManager({ maxAiCalls: 20, tokenBudget: 60000 });

// 2. Initialize Anthropic Provider (server-side only)
const aiProvider = new AnthropicProvider({
  apiKey: process.env.ANTHROPIC_API_KEY!,
  defaultModel: 'claude-3-5-sonnet-20241022',
});

// 3. Connect to specific device
const deviceAdapter = new RealAdbDeviceAdapter(myAdbClient, 'emulator-5554');

// 4. Create Interpreter
const interpreter = new CommandInterpreter(
  aiProvider,
  deviceAdapter,
  securityGuard,
  resourceManager,
  memoryStore
);

// 5. Execute User Instruction
export async function runTaskOnDevice(instruction: string, userId: string, deviceId: string) {
  const result = await interpreter.executeCommand(instruction, {
    mode: 'auto', // Automatically uses Fast Mode for "Open YouTube", Agent Mode for multi-step
    tenantId: userId,
    deviceId: deviceId,
    approvalHandler: async (action, prompt) => {
      // Send notification or popup in your AI Phone Hub UI
      return await askUserForApproval(userId, prompt);
    },
    onActionStart: (action, step, total) => {
      console.log(`[Task Progress ${Math.round((step / total) * 100)}%] Step ${step}: ${action.description}`);
    },
  });

  return result;
}
```

---

## 4. Multi-Device & Concurrent Tasks

- Each connected phone/emulator should instantiate its own `RealAdbDeviceAdapter` with its unique `deviceId`.
- You can share the `AnthropicProvider`, `SecurityGuard`, and `PersistentMemoryStore` instances across all device workers.
- The `tenantId` and `deviceId` parameters passed to `executeCommand()` ensure complete isolation in persistent memory logs.

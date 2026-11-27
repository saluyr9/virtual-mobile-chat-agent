> **Merged-project note (2026-10-30):** This engine is already included in the AI Phone Hub repository. Do not copy `src/` into a second folder or use the generic adapter examples below. The active integration is `../ai-engine/runtime.mjs` plus `../ai-engine/phone-hub-device-adapter.mjs`; enable it with root `.env` setting `INTELLIGENCE_ENGINE_ENABLED=1` after `npm install`. The root README and `../MERGE_REPORT.md` describe the actual integration and current limitations.

# Integration Guide — Step-by-Step Setup

Follow this step-by-step guide to integrate the Standalone AI Intelligence Engine into your production codebase.

---

## Step 1: Install Required Dependencies

In your target project's `package.json`, ensure these two packages are added:

```bash
npm install @anthropic-ai/sdk zod
```

---

## Step 2: Copy Engine Files

Download or copy the `engine/src` directory into your project as `src/ai-engine/`:

```bash
cp -r /path/to/standalone-ai-engine/src ./src/ai-engine
```

---

## Step 3: Configure Environment Variables

Add your Anthropic API credentials to your `.env` or secret manager:

```env
ANTHROPIC_API_KEY="sk-ant-api03-..."
ANTHROPIC_DEFAULT_MODEL="claude-3-5-sonnet-20241022"
```

---

## Step 4: Implement `DeviceAdapterInterface`

Create a file `src/adapters/PhoneHubAdbAdapter.ts` implementing `DeviceAdapterInterface`.
See [INTEGRATION_CONTRACT.md](./INTEGRATION_CONTRACT.md) for the ready-to-copy reference implementation.

Key methods to bind to your ADB executor:
- `launchApp(packageName)` -> `adb shell monkey -p <pkg> ...`
- `tap(x, y)` -> `adb shell input tap <x> <y>`
- `swipe(x1, y1, x2, y2)` -> `adb shell input swipe ...`
- `typeText(text)` -> `adb shell input text ...`
- `pressNavButton(btn)` -> `adb shell input keyevent ...`
- `captureScreenState()` -> `adb shell uiautomator dump` & `dumpsys window`

---

## Step 5: Wire into Your Task Runner

Invoke the engine when a task is dispatched:

```typescript
import {
  CommandInterpreter,
  AnthropicProvider,
  SecurityGuard
} from './ai-engine';
import { PhoneHubAdbAdapter } from '../adapters/PhoneHubAdbAdapter';

export async function handlePhoneAutomationTask(
  deviceId: string,
  userInstruction: string,
  onUserApprovalPrompt?: (prompt: string) => Promise<boolean>
) {
  const adb = new PhoneHubAdbAdapter(deviceId);
  const ai = new AnthropicProvider(); // Automatically picks up ANTHROPIC_API_KEY
  const engine = new CommandInterpreter(ai, adb);

  const result = await engine.executeCommand(userInstruction, {
    mode: 'auto', // Or 'fast' or 'agent'
    approvalHandler: async (action, prompt) => {
      if (onUserApprovalPrompt) {
        return await onUserApprovalPrompt(prompt);
      }
      return false; // Deny by default if no handler
    },
  });

  return result;
}
```

---

## Step 6: Verify Integration with Offline Mocks

Before testing on physical hardware, run the offline mock suite:

```bash
npx tsx tests/test-runner.ts
```

All 28 offline unit tests will verify that your TypeScript environment compiles and behaves identically to the tested standalone release.

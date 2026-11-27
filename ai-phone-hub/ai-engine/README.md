# AI Phone Hub — Standalone AI Intelligence Engine (V2)

A complete, production-grade, portable AI Intelligence Engine designed to automate Android phones and emulators through clean, abstract interfaces.

Built specifically to be copied into your existing **AI Phone Hub** project and connected directly to your existing Android ADB provider and task execution pipeline without modifying your core architecture.

---

## 🌟 Key Features (V2)

1. **Anthropic Claude Integration (Server-Side Only)**:
   - Official `@anthropic-ai/sdk` integration with multimodal vision capability.
   - Configurable models (`claude-3-5-sonnet-20241022`, `claude-3-7-sonnet-20250219`, `claude-3-5-haiku-20241022`).
   - Secure environment variable configuration (`ANTHROPIC_API_KEY`) strictly on the server backend.
   - Concise action rationales and structured planning (zero requests for private chain-of-thought).
   - Exponential backoff retries, rate-limit error mapping, and live token/cost tracking.

2. **Dual-Speed Architecture**:
   - **Fast Mode**: Executes deterministic commands ("Open YouTube", "Press Home", "Wait 2s", "Close YouTube") in **0 AI calls**, or single-shot 1-call plans without reasoning overhead.
   - **Agent Mode**: Multi-turn autonomous ReAct (Reason + Act + Observe + Verify) loop for complex instructions with dynamic percentage progress calculation, step deadlines, and safe failure recovery.

3. **Real Screen Visual Understanding**:
   - Real screenshot input with base64 multimodal image feeding into vision-capable Anthropic models.
   - Bidirectional coordinate mapping between screenshot dimensions (e.g. 1080x2400) and device display dimensions (e.g. 720x1600).
   - UI hierarchy analysis, visible text recognition, and screen layout-shift detection.
   - Honest vision capability detection: does not claim vision analysis if no vision-compatible model is configured.

4. **Strict JSON Action Planning**:
   - Complete Zod runtime schemas for all supported Android actions: `launch_app`, `close_app`, `tap`, `swipe`, `type_text`, `press_nav_button`, `wait`, `read_screen`, `capture_screenshot`.
   - Rejects unlisted, unsafe, or arbitrary shell commands.
   - Bounds-checking against real screen physical pixel dimensions.

5. **Honest Verification Engine**:
   - Captures empirical before-and-after screen observations.
   - Computes screen change diffs (package changes, newly added texts, text similarity ratio, layout shifts).
   - Reports clear statuses: `SUCCESS`, `FAILURE`, or `UNVERIFIED`.
   - **App-specific message verification rule**: Strictly requires message bubble transcript evidence or delivery status before verifying a sent message; marks blind "Send" taps as `UNVERIFIED`.

6. **Persistent Memory Store**:
   - File-backed persistent conversation and task state (`.engine_memory.json`) that survives application and server restarts.
   - Multi-tenant and device context isolation (`tenantId`, `deviceId`).
   - Task search, history retrieval, and audit records.

7. **Security & Prompt Injection Armor**:
   - Treats all Android screen text, OCR, and accessibility hierarchies as **untrusted user input**.
   - Defangs embedded prompt injections and encloses observations inside tamper-resistant delimiter boundaries.
   - Human approval gate for sensitive actions (System Settings, factory reset, payments, credit card inputs, SSNs, credentials).
   - Redacts API keys and bearer tokens from traces.

8. **Resource & Budget Management**:
   - Configurable max AI calls per task, token budget ceilings, maximum agent steps, and total execution deadlines.
   - Prevents runaway billing or infinite loops with `BudgetExceededError`.

9. **Production-Ready Device Adapter Contract (`DeviceAdapterInterface`)**:
   - Clean, provider-independent interface with full error hierarchy (`DeviceError`, `DeviceTimeoutError`, `DeviceOfflineError`).
   - Supports `getDeviceInfo()`, `getDeviceStatus()`, `launchApp()`, `closeApp()`, `tap()`, `swipe()`, `typeText()`, `pressNavButton()`, and `captureScreenState()`.

---

## 🚀 Quick Start

### 1. Build the Engine
```bash
cd engine
npm run build
```
This generates production distribution bundles in `engine/dist/` (`index.js` CJS, `index.mjs` ESM, and `index.d.ts` types).

### 2. Run the Engine Server
From the workspace root:
```bash
npm run dev
```
Starts full-stack Express server on port 3000 hosting the interactive testbed and the secure backend API.

### 3. Basic Usage (Zero-Call Fast Mode)
```typescript
import {
  CommandInterpreter,
  AnthropicProvider,
  MockDeviceAdapter
} from './engine/src/index';

const ai = new AnthropicProvider();
const device = new MockDeviceAdapter();
const engine = new CommandInterpreter(ai, device);

// Execute a simple command
const result = await engine.executeCommand('Open YouTube');
console.log(result.summary);
// Output: "Fast Mode completed: 1 actions executed." (0 AI calls spent!)
```

### 4. Autonomous Multimodal Agent Mode
```typescript
const result = await engine.executeCommand(
  'Open YouTube, search for lofi hip hop, and tap the first result',
  { mode: 'agent' }
);

console.log('Task Success:', result.success);
console.log('Steps Taken:', result.agentReport?.totalSteps);
console.log('Progress:', result.agentReport?.progressPercentage + '%');
console.log('Tokens Used:', result.usage.totalTokens);
```

---

## 📚 Documentation Directory

- [Architecture Overview](ARCHITECTURE.md) — Comprehensive system architecture, module interactions, and sequence flows.
- [API Reference](API.md) — Complete TypeScript class, method, and schema signatures.
- [Integration Guide](AI_PHONE_HUB_INTEGRATION_GUIDE.md) — Step-by-step ADB wiring and task scheduling integration for your AI Phone Hub.
- [Integration Contract](INTEGRATION_CONTRACT.md) — Exact specifications for `DeviceAdapterInterface`.
- [Security Architecture](SECURITY.md) — Prompt injection defenses, sensitive action gates, and secret redaction.
- [Testing Guide](TESTING.md) — Guide to the 15 test suites and running procedures.
- [Examples](EXAMPLES.md) — Code examples for various automation scenarios.

---

## 🧪 Testing

Run all 15 test suites (44+ tests):
```bash
npx tsx engine/tests/test-runner.ts
```

All 14 unit test suites execute in < 1s with zero API key dependencies. The 1 live Anthropic suite executes if `ANTHROPIC_API_KEY` is present.

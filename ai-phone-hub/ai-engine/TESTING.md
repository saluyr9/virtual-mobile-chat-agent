# Testing Guide — Standalone AI Intelligence Engine

This document describes the testing architecture, test suites, and procedures for validating the AI Intelligence Engine.

---

## 1. Test Architecture Overview

The engine features comprehensive automated testing spanning **15 test suites** and **44+ test cases** covering all critical operational pathways:

- **Mocked / Offline Unit Tests (14 suites)**: Require zero API keys, no network access, and zero token costs. Run in < 1 second using deterministic mock providers and simulated device states.
- **Live Anthropic Integration Tests (1 suite)**: Tests real communication with Anthropic's Claude API when `ANTHROPIC_API_KEY` is present. Automatically skipped with an informative notice if no key is set.

---

## 2. Running Tests

### Option A: From the Command Line
Run all engine test suites:
```bash
npx tsx engine/tests/test-runner.ts
```

Or from the engine directory:
```bash
cd engine
npm test
```

### Option B: From the Application UI
Open the **Test Suite** tab in the AI Phone Hub web interface and click **"Run All Engine Tests"**. Real-time results, pass/fail status, and durations are displayed per suite.

### Option C: Via REST API
```bash
curl -X POST http://localhost:3000/api/engine/run-tests
```

---

## 3. Test Suites Directory & Coverage

| Suite File | Category | Focus Areas |
|---|---|---|
| `unit/action-validation.test.ts` | Action Schema | Validates `launch_app`, `close_app`, `tap`, `swipe`, `type_text`, `press_nav_button`. Verifies bounds checking and schema rejection. |
| `unit/fast-mode.test.ts` | Fast Mode | 0-call deterministic command matching, 1-call plans, structured output parsing without chain-of-thought overhead. |
| `unit/agent-mode.test.ts` | Agent Mode | Autonomous ReAct loops, multi-step execution, progress tracking, concise rationales, deadline enforcement. |
| `unit/verification.test.ts` | Verification | Before/after screen diffs, empirical evidence records, **app-specific message-sent rules** (refusal to mark blind Send tap as verified). |
| `unit/security-prompt-injection.test.ts` | Security | Screen text sanitization, prompt injection defanging, delimiter isolation, untrusted input containment. |
| `unit/sensitive-approvals.test.ts` | Security | Interception of sensitive taps (factory reset, account deletion) and sensitive inputs (credit card numbers, SSNs, credentials). |
| `unit/coordinate-mapping.test.ts` | Observation | Bidirectional coordinate transformation between screenshot dimensions (e.g. 1080x2400) and device display dimensions (e.g. 720x1600). |
| `unit/visual-observation.test.ts` | Observation | Vision model support detection, multimodal image payload formatting, screen change layout shift scoring. |
| `unit/persistent-memory.test.ts` | Memory | File-backed task persistence across restarts (`.engine_memory.json`), tenant isolation, memory cleanup. |
| `unit/device-adapter-contract.test.ts` | Device Contract | Verification of `DeviceAdapterInterface`, `DeviceInfo`, `DeviceStatus`, and error hierarchy (`DeviceError`, `DeviceTimeoutError`, `DeviceOfflineError`). |
| `unit/token-budget.test.ts` | Resource Limits | Token budgeting, max AI calls enforcement, timeout halts, `BudgetExceededError` triggering. |
| `unit/execution-recovery.test.ts` | Execution Engine | Transient failure retries, non-retriable failure halts, device offline recovery, cancellation tokens. |
| `unit/invalid-json.test.ts` | Robustness | Recovery from malformed AI output, markdown code fence stripping, syntax error correction. |
| `unit/ai-provider.test.ts` | AI Provider | Abstract provider contract, rate-limit error mapping, mock provider determinism. |
| `live/real-anthropic.test.ts` | Live Integration | Live Claude API handshake, token counting, structured JSON response handling with `ANTHROPIC_API_KEY`. |

---

## 4. Honest Test Philosophy

- **Zero Mock Concealment**: Tests explicitly verify that when an action cannot be verified with empirical evidence (e.g. tapping "Send" without seeing the message bubble appear in the chat view), the status is marked as `UNVERIFIED` rather than claimed as `SUCCESS`.
- **Zero Hallucinated Capabilities**: When no vision-capable model is configured, the engine flags `hasVisionSupport = false` and skips multimodal payload generation.
- **Fail-Safe Security**: If a sensitive action approval handler returns `false` or rejects, the engine immediately aborts the step and logs the security rejection.

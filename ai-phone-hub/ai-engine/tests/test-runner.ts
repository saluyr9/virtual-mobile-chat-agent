/**
 * @file test-runner.ts
 * Unified test suite runner for the AI Intelligence Engine.
 * Runs all unit tests, mock tests, and live tests, producing structured results.
 */

import { runActionValidationTests } from './unit/action-validation.test.ts';
import { runInvalidJsonTests } from './unit/invalid-json.test.ts';
import { runAIProviderTests } from './unit/ai-provider.test.ts';
import { runFastModeTests } from './unit/fast-mode.test.ts';
import { runAgentModeTests } from './unit/agent-mode.test.ts';
import { runVisualObservationTests } from './unit/visual-observation.test.ts';
import { runCoordinateMappingTests } from './unit/coordinate-mapping.test.ts';
import { runPersistentMemoryTests } from './unit/persistent-memory.test.ts';
import { runSensitiveApprovalsTests } from './unit/sensitive-approvals.test.ts';
import { runDeviceAdapterContractTests } from './unit/device-adapter-contract.test.ts';
import { runExecutionRecoveryTests } from './unit/execution-recovery.test.ts';
import { runVerificationTests } from './unit/verification.test.ts';
import { runTokenBudgetTests } from './unit/token-budget.test.ts';
import { runSecurityTests } from './unit/security-prompt-injection.test.ts';
import { runRealAnthropicTests } from './live/real-anthropic.test.ts';

export interface TestResultItem {
  suite: string;
  name: string;
  passed: boolean;
  skipped?: boolean;
  skipReason?: string;
  error?: string;
}

export interface TestSuiteSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  results: TestResultItem[];
}

export async function runAllEngineTests(): Promise<TestSuiteSummary> {
  const startTime = Date.now();
  const allResults: TestResultItem[] = [];

  const suites: Array<{ name: string; runner: () => Promise<any[]> }> = [
    { name: 'Action Validation Tests', runner: runActionValidationTests },
    { name: 'Invalid JSON Tests', runner: runInvalidJsonTests },
    { name: 'AI Provider Mock Tests', runner: runAIProviderTests },
    { name: 'Fast Mode Tests', runner: runFastModeTests },
    { name: 'Agent Mode Tests', runner: runAgentModeTests },
    { name: 'Visual Observation Tests', runner: runVisualObservationTests },
    { name: 'Coordinate Mapping Tests', runner: runCoordinateMappingTests },
    { name: 'Persistent Memory Tests', runner: runPersistentMemoryTests },
    { name: 'Sensitive Approvals Tests', runner: runSensitiveApprovalsTests },
    { name: 'Device Adapter Contract Tests', runner: runDeviceAdapterContractTests },
    { name: 'Execution & Recovery Tests', runner: runExecutionRecoveryTests },
    { name: 'Verification & Honest Reporting Tests', runner: runVerificationTests },
    { name: 'Token Budget & Resource Tests', runner: runTokenBudgetTests },
    { name: 'Security & Prompt Injection Tests', runner: runSecurityTests },
    { name: 'Real Anthropic Live API Tests', runner: runRealAnthropicTests },
  ];

  for (const suite of suites) {
    try {
      const suiteResults = await suite.runner();
      for (const res of suiteResults) {
        allResults.push({
          suite: suite.name,
          ...res,
        });
      }
    } catch (err: any) {
      allResults.push({
        suite: suite.name,
        name: `Suite Runner Fatal Failure: ${suite.name}`,
        passed: false,
        error: err.message,
      });
    }
  }

  const durationMs = Date.now() - startTime;
  const passed = allResults.filter((r) => r.passed && !r.skipped).length;
  const skipped = allResults.filter((r) => r.skipped).length;
  const failed = allResults.filter((r) => !r.passed).length;

  return {
    total: allResults.length,
    passed,
    failed,
    skipped,
    durationMs,
    results: allResults,
  };
}

// Run immediately if executed via node or tsx directly
if (typeof process !== 'undefined' && process.argv && process.argv[1]?.includes('test-runner')) {
  console.log('================================================================');
  console.log('AI PHONE HUB — STANDALONE AI INTELLIGENCE ENGINE TEST SUITE');
  console.log('================================================================\n');

  runAllEngineTests().then((summary) => {
    summary.results.forEach((r) => {
      if (r.skipped) {
        console.log(`🟡 [SKIPPED] [${r.suite}] ${r.name}`);
        if (r.skipReason) console.log(`   Reason: ${r.skipReason}`);
      } else if (r.passed) {
        console.log(`✅ [PASS] [${r.suite}] ${r.name}`);
      } else {
        console.error(`❌ [FAIL] [${r.suite}] ${r.name}`);
        if (r.error) console.error(`   Error: ${r.error}`);
      }
    });

    console.log('\n----------------------------------------------------------------');
    console.log(`SUMMARY: ${summary.total} Total | ${summary.passed} Passed | ${summary.failed} Failed | ${summary.skipped} Skipped`);
    console.log(`Duration: ${summary.durationMs}ms`);
    console.log('----------------------------------------------------------------\n');

    if (summary.failed > 0) {
      process.exit(1);
    }
  });
}

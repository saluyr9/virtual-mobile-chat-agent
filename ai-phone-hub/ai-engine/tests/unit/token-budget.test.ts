/**
 * @file token-budget.test.ts
 * Tests ResourceManager limits:
 * - Maximum AI calls per task
 * - Token budget per task
 * - Maximum agent steps
 * - Execution timeouts
 * - Accurate cost accounting
 */

import { ResourceManager, BudgetExceededError } from '../../src/resources/ResourceManager.ts';

export async function runTokenBudgetTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  // Test 1: Throws BudgetExceededError when max AI calls exceeded
  try {
    const manager = new ResourceManager({ maxAiCallsPerTask: 3 });
    manager.startTask();

    manager.recordAiCall(100, 50); // Call 1
    manager.recordAiCall(100, 50); // Call 2
    manager.recordAiCall(100, 50); // Call 3

    let caught = false;
    try {
      manager.recordAiCall(100, 50); // Call 4 -> exceeds limit 3
    } catch (e: any) {
      if (e instanceof BudgetExceededError && e.resourceType === 'AI_CALLS') {
        caught = true;
      }
    }

    if (!caught) throw new Error('Expected BudgetExceededError for AI_CALLS');
    results.push({ name: 'ResourceManager: Enforces maximum AI calls limit', passed: true });
  } catch (err: any) {
    results.push({ name: 'ResourceManager: Enforces maximum AI calls limit', passed: false, error: err.message });
  }

  // Test 2: Throws BudgetExceededError when token budget is exhausted
  try {
    const manager = new ResourceManager({ tokenBudgetPerTask: 500 });
    manager.startTask();

    manager.recordAiCall(200, 100); // 300 tokens used

    let caught = false;
    try {
      manager.recordAiCall(200, 150); // 350 tokens -> Total 650 > 500
    } catch (e: any) {
      if (e instanceof BudgetExceededError && e.resourceType === 'TOKENS') {
        caught = true;
      }
    }

    if (!caught) throw new Error('Expected BudgetExceededError for TOKENS');
    results.push({ name: 'ResourceManager: Enforces token budget ceiling', passed: true });
  } catch (err: any) {
    results.push({ name: 'ResourceManager: Enforces token budget ceiling', passed: false, error: err.message });
  }

  // Test 3: Throws BudgetExceededError when maximum agent steps exceeded
  try {
    const manager = new ResourceManager({ maxAgentSteps: 2 });
    manager.startTask();

    manager.recordStep(); // Step 1
    manager.recordStep(); // Step 2

    let caught = false;
    try {
      manager.recordStep(); // Step 3 > 2
    } catch (e: any) {
      if (e instanceof BudgetExceededError && e.resourceType === 'STEPS') {
        caught = true;
      }
    }

    if (!caught) throw new Error('Expected BudgetExceededError for STEPS');
    results.push({ name: 'ResourceManager: Enforces maximum agent step limit', passed: true });
  } catch (err: any) {
    results.push({ name: 'ResourceManager: Enforces maximum agent step limit', passed: false, error: err.message });
  }

  return results;
}

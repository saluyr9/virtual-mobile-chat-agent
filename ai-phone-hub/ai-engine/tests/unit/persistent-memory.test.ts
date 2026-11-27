/**
 * @file persistent-memory.test.ts
 * Unit tests for PersistentMemoryStore: verifies tasks survive restarts
 * and context formatting preserves previous task memory.
 */

import fs from 'fs';
import path from 'path';
import { PersistentMemoryStore } from '../../src/memory/PersistentMemoryStore.ts';

export async function runPersistentMemoryTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const testFile = path.resolve(process.cwd(), '.test_memory_store.json');

  // Cleanup before test
  if (fs.existsSync(testFile)) fs.unlinkSync(testFile);

  // Test 1: Memory records task and survives new instance creation (restart simulation)
  try {
    const store1 = new PersistentMemoryStore({ storageFilePath: testFile });
    store1.recordTask({
      taskId: 'task_001',
      instruction: 'Open YouTube',
      mode: 'fast',
      success: true,
      timestamp: Date.now(),
      summary: 'YouTube launched successfully',
      actionsCount: 1,
      tokensUsed: 0,
      tenantId: 'tenant_abc',
    });

    if (store1.getCount() !== 1) {
      throw new Error(`Expected 1 task recorded, got ${store1.getCount()}`);
    }

    // Simulate restart by instantiating new store reading the same file
    const store2 = new PersistentMemoryStore({ storageFilePath: testFile });
    if (store2.getCount() !== 1) {
      throw new Error(`Expected persisted count 1 after restart, got ${store2.getCount()}`);
    }

    const tasks = store2.getRecentTasks(1);
    if (tasks[0].taskId !== 'task_001' || tasks[0].instruction !== 'Open YouTube') {
      throw new Error(`Persisted task data corrupted: ${JSON.stringify(tasks[0])}`);
    }

    results.push({ name: 'PersistentMemory: Task memory survives restart from disk storage', passed: true });
  } catch (err: any) {
    results.push({ name: 'PersistentMemory: Task memory survives restart from disk storage', passed: false, error: err.message });
  }

  // Test 2: Formats context for prompt and filters by tenant
  try {
    const store = new PersistentMemoryStore({ storageFilePath: testFile });
    const promptCtx = store.formatContextForPrompt(3, 'tenant_abc');
    if (!promptCtx.includes('Open YouTube') || !promptCtx.includes('SUCCESS')) {
      throw new Error(`Expected formatted prompt context, got: "${promptCtx}"`);
    }

    // Different tenant should be isolated
    const otherTenantCtx = store.formatContextForPrompt(3, 'tenant_different');
    if (otherTenantCtx.length > 0) {
      throw new Error(`Expected empty context for isolated tenant, got: "${otherTenantCtx}"`);
    }

    results.push({ name: 'PersistentMemory: Formats context for AI prompt and isolates tenants', passed: true });
  } catch (err: any) {
    results.push({ name: 'PersistentMemory: Formats context for AI prompt and isolates tenants', passed: false, error: err.message });
  }

  // Cleanup test file
  if (fs.existsSync(testFile)) {
    try {
      fs.unlinkSync(testFile);
    } catch {
      // Ignore
    }
  }

  return results;
}

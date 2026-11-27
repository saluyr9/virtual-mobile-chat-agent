import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PhoneHubDeviceAdapter } from './phone-hub-device-adapter.mjs';

/** Load the TypeScript engine only when the feature is explicitly enabled. */
export async function createIntelligenceRunner({ apiKey, model, dataDir = './data/intelligence-memory' } = {}) {
  if (!apiKey) throw new Error('INTELLIGENCE_ENGINE_ENABLED requires AI_API_KEY or ANTHROPIC_API_KEY');
  const { register } = await import('tsx/esm/api');
  register();
  const engine = await import('./src/index.ts');
  fs.mkdirSync(dataDir, { recursive: true });

  return async function runIntelligenceTask({ hub, providerDeviceId, instruction, userId, phoneId, taskId, deadlineAt, abortSignal, onActionStart, onActionResult }) {
    const identity = crypto.createHash('sha256').update(`${userId}:${phoneId}`).digest('hex');
    const memoryStore = new engine.PersistentMemoryStore({ storageFilePath: path.resolve(dataDir, `${identity}.json`), maxStoredTasks: 100 });
    const aiProvider = new engine.AnthropicProvider({ apiKey, defaultModel: model || 'claude-sonnet-5-5' });
    const device = new PhoneHubDeviceAdapter(hub.p, providerDeviceId);
    const interpreter = new engine.CommandInterpreter(aiProvider, device, new engine.SecurityGuard(), new engine.ResourceManager(), memoryStore);
    return interpreter.executeCommand(instruction, {
      mode: 'auto', tenantId: userId, deviceId: phoneId, deadlineAt, abortSignal,
      // Sensitive actions fail closed until a dedicated, durable approval UI is connected.
      approvalHandler: async () => false,
      onActionStart,
      onActionResult,
    });
  };
}

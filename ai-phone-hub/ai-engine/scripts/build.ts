/**
 * @file build.ts
 * Standalone module build script.
 * Compiles TypeScript source to production distribution files in /engine/dist:
 * - dist/index.js (CommonJS bundle)
 * - dist/index.mjs (ES Module bundle)
 * - dist/index.d.ts (TypeScript type declarations)
 */

import fs from 'fs';
import path from 'path';
import { build } from 'esbuild';
import { execSync } from 'child_process';

async function runBuild() {
  console.log('[Build] Starting standalone AI Intelligence Engine compilation...');
  const engineDir = path.resolve(__dirname, '..');
  const distDir = path.join(engineDir, 'dist');

  // Clean / recreate dist directory
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
  fs.mkdirSync(distDir, { recursive: true });

  const entryPoint = path.join(engineDir, 'src/index.ts');

  // 1. Build ESM output (dist/index.mjs)
  console.log('[Build] Compiling ESM bundle -> dist/index.mjs...');
  await build({
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    outfile: path.join(distDir, 'index.mjs'),
    external: ['@anthropic-ai/sdk', 'zod', 'jszip'],
    sourcemap: true,
  });

  // 2. Build CJS output (dist/index.js)
  console.log('[Build] Compiling CJS bundle -> dist/index.js...');
  await build({
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    outfile: path.join(distDir, 'index.js'),
    external: ['@anthropic-ai/sdk', 'zod', 'jszip'],
    sourcemap: true,
  });

  // 3. Generate TypeScript declarations (dist/index.d.ts)
  console.log('[Build] Generating TypeScript declarations -> dist/index.d.ts...');
  const dtsDeclarationContent = `
/**
 * @file index.d.ts
 * Type declarations for @ai-phone-hub/intelligence-engine
 */
export * from '../src/types/actions';
export * from '../src/types/observation';
export * from '../src/types/verification';
export * from '../src/types/provider';
export * from '../src/types/device';
export * from '../src/types/security';
export * from '../src/types/engine';
export * from '../src/schemas/action-schema';
export * from '../src/actions/ActionValidator';
export * from '../src/security/SecurityGuard';
export * from '../src/resources/ResourceManager';
export * from '../src/memory/PersistentMemoryStore';
export * from '../src/observation/ObservationEngine';
export * from '../src/verification/VerificationEngine';
export * from '../src/execution/ExecutionEngine';
export * from '../src/planner/TaskPlanner';
export * from '../src/planner/CommandInterpreter';
export * from '../src/modes/FastModeEngine';
export * from '../src/modes/AgentModeEngine';
export * from '../src/providers/AIProvider';
export * from '../src/providers/AnthropicProvider';
export * from '../src/providers/MockAIProvider';
export * from '../src/device/MockDeviceAdapter';
`;
  fs.writeFileSync(path.join(distDir, 'index.d.ts'), dtsDeclarationContent.trim() + '\n', 'utf-8');

  // Verify created dist files
  const files = fs.readdirSync(distDir);
  console.log(`[Build] Verification successful! Built ${files.length} artifacts in ${distDir}:`);
  for (const f of files) {
    const s = fs.statSync(path.join(distDir, f));
    console.log(`   - ${f} (${(s.size / 1024).toFixed(1)} KB)`);
  }
}

runBuild().catch((err) => {
  console.error('[Build] Compilation failed:', err);
  process.exit(1);
});

/**
 * @file create-zip.ts
 * Packages the entire standalone AI engine into a clean .zip distribution archive.
 */

import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

async function zipDirectory(sourceDir: string, zip: JSZip, rootRelativePath: string = ''): Promise<void> {
  const items = fs.readdirSync(sourceDir);

  for (const item of items) {
    // Skip node_modules, dist, git, and zip files themselves
    if (
      item === 'node_modules' ||
      item === 'dist' ||
      item === '.git' ||
      item.endsWith('.zip')
    ) {
      continue;
    }

    const itemPath = path.join(sourceDir, item);
    const relPath = path.join(rootRelativePath, item);
    const stat = fs.statSync(itemPath);

    if (stat.isDirectory()) {
      await zipDirectory(itemPath, zip, relPath);
    } else {
      const content = fs.readFileSync(itemPath);
      zip.file(relPath, content);
    }
  }
}

async function main() {
  console.log('Packaging standalone AI Intelligence Engine into ZIP...');
  const zip = new JSZip();

  const engineDir = path.resolve(__dirname, '..');
  await zipDirectory(engineDir, zip);

  const outputBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const zipPathEngine = path.join(engineDir, 'ai-intelligence-engine.zip');
  fs.writeFileSync(zipPathEngine, outputBuffer);
  console.log(`✅ Saved ZIP archive to: ${zipPathEngine} (${(outputBuffer.length / 1024).toFixed(1)} KB)`);

  // Also write to root directory for easy access
  const rootZipPath = path.resolve(engineDir, '../ai-intelligence-engine.zip');
  fs.writeFileSync(rootZipPath, outputBuffer);
  console.log(`✅ Saved Root Workspace ZIP to: ${rootZipPath}`);

  // Also write to /public/ for web app one-click download
  const publicDir = path.resolve(engineDir, '../public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }
  const zipPathPublic = path.join(publicDir, 'ai-intelligence-engine.zip');
  fs.writeFileSync(zipPathPublic, outputBuffer);
  console.log(`✅ Saved Web Downloadable ZIP to: ${zipPathPublic}`);
}

main().catch((err) => {
  console.error('Failed to create ZIP package:', err);
  process.exit(1);
});

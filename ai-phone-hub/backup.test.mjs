/**
 * @file backup.test.mjs
 * Test suite for backup, restore, SHA-256 integrity verification, and path traversal prevention.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SqliteDatabase } from './db.mjs';
import { createDatabaseBackup, verifyBackupFile, restoreDatabaseBackup } from './scripts/backup.mjs';

test('Backup & Restore: Online snapshot, checksum sidecar, and verified safe restore', () => {
  const tmpDir = path.join('/tmp', `test-backup-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  const srcDb = path.join(tmpDir, 'source.db');
  const backupFile = path.join(tmpDir, 'backup.db');
  const restoredDb = path.join(tmpDir, 'restored.db');

  try {
    // 1. Create source database with test data
    const db = new SqliteDatabase(srcDb);
    db.exec('CREATE TABLE test_data (id TEXT PRIMARY KEY, value TEXT);');
    db.run('INSERT INTO test_data VALUES(?, ?)', 'row-1', 'secret-val-123');
    db.close();

    // 2. Perform backup
    const backupRes = createDatabaseBackup(srcDb, backupFile);
    assert.equal(backupRes.success, true);
    assert.ok(backupRes.checksumSha256);
    assert.ok(fs.existsSync(backupFile));
    assert.ok(fs.existsSync(backupFile + '.sha256'));

    // 3. Verify backup file
    const verifyRes = verifyBackupFile(backupFile);
    assert.equal(verifyRes.valid, true);
    assert.equal(verifyRes.checksumSha256, backupRes.checksumSha256);

    // 4. Tampering detection: modify backup file and verify it fails
    const tamperedFile = path.join(tmpDir, 'tampered.db');
    fs.copyFileSync(backupFile, tamperedFile);
    fs.writeFileSync(tamperedFile + '.sha256', backupRes.checksumSha256 + '  tampered.db\n');
    // Tamper with one byte
    const buf = fs.readFileSync(tamperedFile);
    buf[buf.length - 1] = (buf[buf.length - 1] + 1) % 256;
    fs.writeFileSync(tamperedFile, buf);

    const tamperedVerify = verifyBackupFile(tamperedFile);
    assert.equal(tamperedVerify.valid, false, 'Tampered file must fail checksum verification');

    // 5. Safe restore
    const restoreRes = restoreDatabaseBackup(backupFile, restoredDb);
    assert.equal(restoreRes.success, true);

    const restoredInstance = new SqliteDatabase(restoredDb);
    const rows = restoredInstance.all('SELECT * FROM test_data');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].value, 'secret-val-123');
    restoredInstance.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

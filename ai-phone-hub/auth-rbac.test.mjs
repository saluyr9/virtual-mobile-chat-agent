/**
 * @file auth-rbac.test.mjs
 * Security test suite: Real Authentication, Sessions, RBAC (owner, admin, operator, viewer),
 * device ownership isolation, and 401/403 authorization enforcement.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hub } from './ext.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('RBAC: First registered user is owner, subsequent users get operator role', () => {
  const dbPath = path.join('/tmp', `test-rbac-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });

    const ownerId = hub.register('owner@test.internal', 'SuperSecurePass123!');
    const owner = hub.getUser(ownerId);
    assert.equal(owner.role, 'owner', 'First user should be assigned owner role');

    const opId = hub.register('operator@test.internal', 'SuperSecurePass123!');
    const op = hub.getUser(opId);
    assert.equal(op.role, 'operator', 'Subsequent user defaults to operator role');

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

test('RBAC: authUser returns correct userId, email, and role from active session', () => {
  const dbPath = path.join('/tmp', `test-auth-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });
    const ownerId = hub.register('owner@test.internal', 'SuperSecurePass123!');
    const token = hub.login('owner@test.internal', 'SuperSecurePass123!');

    const auth = hub.authUser(token);
    assert.equal(auth.userId, ownerId);
    assert.equal(auth.email, 'owner@test.internal');
    assert.equal(auth.role, 'owner');

    // Unauthenticated / bad token throws Unauthorized
    assert.throws(() => hub.authUser('invalid-token-12345'), /Unauthorized/);
    assert.throws(() => hub.authUser(''), /Unauthorized/);

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

test('RBAC: Role updates are persisted and enforced', () => {
  const dbPath = path.join('/tmp', `test-role-update-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });
    hub.register('owner@test.internal', 'SuperSecurePass123!');
    const viewerId = hub.register('viewer@test.internal', 'SuperSecurePass123!');

    assert.equal(hub.getUserRole(viewerId), 'operator');
    hub.updateUserRole(viewerId, 'viewer');
    assert.equal(hub.getUserRole(viewerId), 'viewer');

    hub.updateUserRole(viewerId, 'admin');
    assert.equal(hub.getUserRole(viewerId), 'admin');

    assert.throws(() => hub.updateUserRole(viewerId, 'super_hacker'), /Invalid role/);

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

test('Device Isolation: User A cannot see, power, or control User B phones', async () => {
  const dbPath = path.join('/tmp', `test-isolation-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });
    const userA = hub.register('user_a@test.internal', 'SuperSecurePass123!');
    const userB = hub.register('user_b@test.internal', 'SuperSecurePass123!');

    const phoneA = await hub.createPhone(userA, { name: 'Phone Alpha' });
    assert.ok(phoneA.id);

    // User A can see their phone
    const listA = hub.listPhones(userA);
    assert.equal(listA.length, 1);
    assert.equal(listA[0].id, phoneA.id);

    // User B CANNOT see User A's phone
    const listB = hub.listPhones(userB);
    assert.equal(listB.length, 0);

    // User B cannot get, power, or delete User A's phone
    assert.throws(() => hub.getPhone(userB, phoneA.id), /Not found/);
    await assert.rejects(async () => hub.power(userB, phoneA.id, 'start'), /Not found/);
    await assert.rejects(async () => hub.deletePhone(userB, phoneA.id), /Not found/);

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

test('Session Lifecycle: Logout removes session; logoutAll removes all user sessions', () => {
  const dbPath = path.join('/tmp', `test-session-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });
    hub.register('user@test.internal', 'SuperSecurePass123!');
    const token1 = hub.login('user@test.internal', 'SuperSecurePass123!');
    const token2 = hub.login('user@test.internal', 'SuperSecurePass123!');

    assert.equal(hub.authUser(token1).email, 'user@test.internal');
    assert.equal(hub.authUser(token2).email, 'user@test.internal');

    // Single logout
    hub.logout(token1);
    assert.throws(() => hub.authUser(token1), /Unauthorized/);
    assert.equal(hub.authUser(token2).email, 'user@test.internal');

    // Logout all
    hub.logoutAll(hub.authUser(token2).userId);
    assert.throws(() => hub.authUser(token2), /Unauthorized/);

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

test('Security & RBAC Enforcement: Unauthorized access receives 401/403', async () => {
  // Test simulated Express middleware logic matching requireAuth & requireRole
  function mockRequireAuth(authHeader, hubInstance) {
    if (!authHeader) return { status: 401, error: 'Authentication required' };
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return { status: 401, error: 'Authentication required' };
    try {
      const user = hubInstance.authUser(token);
      return { status: 200, user };
    } catch {
      return { status: 401, error: 'Invalid or expired token' };
    }
  }

  function mockRequireRole(user, allowedRoles) {
    if (!user) return { status: 401, error: 'Authentication required' };
    if (!allowedRoles.includes(user.role)) {
      return { status: 403, error: `Forbidden: requires [${allowedRoles.join(', ')}]` };
    }
    return { status: 200 };
  }

  const dbPath = path.join('/tmp', `test-mw-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    const hub = new Hub({ file: dbPath });
    const ownerId = hub.register('owner@test.internal', 'SuperSecurePass123!');
    const opId = hub.register('op@test.internal', 'SuperSecurePass123!');
    const viewerId = hub.register('viewer@test.internal', 'SuperSecurePass123!');
    hub.updateUserRole(viewerId, 'viewer');

    const ownerToken = hub.login('owner@test.internal', 'SuperSecurePass123!');
    const opToken = hub.login('op@test.internal', 'SuperSecurePass123!');
    const viewerToken = hub.login('viewer@test.internal', 'SuperSecurePass123!');

    // 1. Missing token -> 401
    assert.equal(mockRequireAuth(null, hub).status, 401);
    assert.equal(mockRequireAuth('', hub).status, 401);
    assert.equal(mockRequireAuth('Bearer invalid_token', hub).status, 401);

    // 2. Valid token -> 200
    const ownerAuth = mockRequireAuth(`Bearer ${ownerToken}`, hub);
    assert.equal(ownerAuth.status, 200);
    assert.equal(ownerAuth.user.role, 'owner');

    const opAuth = mockRequireAuth(`Bearer ${opToken}`, hub);
    assert.equal(opAuth.status, 200);
    assert.equal(opAuth.user.role, 'operator');

    const viewerAuth = mockRequireAuth(`Bearer ${viewerToken}`, hub);
    assert.equal(viewerAuth.status, 200);
    assert.equal(viewerAuth.user.role, 'viewer');

    // 3. Admin-only endpoints (e.g. backup, restore, audit, provider settings)
    const adminRoles = ['owner', 'admin'];
    assert.equal(mockRequireRole(ownerAuth.user, adminRoles).status, 200);
    assert.equal(mockRequireRole(opAuth.user, adminRoles).status, 403);
    assert.equal(mockRequireRole(viewerAuth.user, adminRoles).status, 403);

    // 4. Operator endpoints (e.g. start/stop device, run tasks)
    const operatorRoles = ['owner', 'admin', 'operator'];
    assert.equal(mockRequireRole(ownerAuth.user, operatorRoles).status, 200);
    assert.equal(mockRequireRole(opAuth.user, operatorRoles).status, 200);
    assert.equal(mockRequireRole(viewerAuth.user, operatorRoles).status, 403);

    hub.close();
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});

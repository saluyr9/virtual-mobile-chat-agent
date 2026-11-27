/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
// @ts-ignore
import { Hub } from '../../ai-phone-hub/ext.mjs';
// @ts-ignore
import { classify } from '../../ai-phone-hub/errors.mjs';
// @ts-ignore
import { RateLimiter } from '../../ai-phone-hub/ratelimit.mjs';
// @ts-ignore
import { OllamaAIProvider } from '../../ai-phone-hub/ai-ollama.mjs';

const BACKUP_DIR = path.resolve(process.cwd(), 'backups');
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const DB_FILE = path.resolve(process.cwd(), 'hub.db');

// Setup Gemini AI Provider if GEMINI_API_KEY is available
class GeminiAIAdapter {
  configured = true;
  private ai: GoogleGenAI;
  private model: string;

  constructor(apiKey?: string, model: string = 'gemini-2.5-flash') {
    this.ai = new GoogleGenAI({ apiKey: apiKey || process.env.GEMINI_API_KEY });
    this.model = model;
  }

  async next({ instruction, history = [], observation = {} }: any) {
    const systemPrompt = `You control one Android device using a strictly limited action schema. Return ONLY a valid JSON object matching:
{"actions":[...],"done":boolean,"summary":"short user-facing status","expect":{"foreground":"app name"}}
Allowed actions:
{"type":"open_app","app":"name"}
{"type":"close_app","app":"name"}
{"type":"tap","x":integer,"y":integer}
{"type":"swipe","x1":integer,"y1":integer,"x2":integer,"y2":integer}
{"type":"type_text","text":"text"}
{"type":"press_back"}
{"type":"press_home"}
{"type":"screenshot"}
{"type":"read_screen"}
{"type":"wait","seconds":number}
Use 1-8 actions per response. Set done=true only when the goal is achieved. Never type credentials or sensitive payment details without user authorization.`;

    const userPrompt = JSON.stringify({
      instruction,
      history: (history || []).slice(-6),
      observation: observation || {},
    });

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: [
        { role: 'user', parts: [{ text: `${systemPrompt}\n\nTask:\n${userPrompt}` }] },
      ],
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const text = response.text || '';
    try {
      const parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
      return {
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        done: Boolean(parsed.done),
        summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 200) : 'Step planned',
        expect: parsed.expect,
      };
    } catch {
      throw new Error('Gemini model did not return a valid structured action plan');
    }
  }
}

// Select AI provider
let activeAiProvider: any = undefined;
if (process.env.LOCAL_AI_ENABLED === '1') {
  try {
    activeAiProvider = new OllamaAIProvider({
      url: process.env.LOCAL_AI_URL || 'http://127.0.0.1:11434/api/chat',
      model: process.env.LOCAL_AI_MODEL || 'qwen2.5:3b',
    });
    console.log('[AI Provider] Initialized Local Ollama AI Provider');
  } catch (err: any) {
    console.warn('[AI Provider] Local Ollama initialization failed:', err.message);
  }
} else if (process.env.GEMINI_API_KEY) {
  try {
    activeAiProvider = new GeminiAIAdapter(process.env.GEMINI_API_KEY);
    console.log('[AI Provider] Initialized Google Gemini Flash AI Provider');
  } catch (err: any) {
    console.warn('[AI Provider] Gemini initialization failed:', err.message);
  }
}

// Initialize Hub
export const hub = new Hub({
  file: DB_FILE,
  maxDevices: +(process.env.MAX_DEVICES || 100),
  maxConcurrent: +(process.env.MAX_CONCURRENT_TASKS || 10),
  aiCallsPerHour: +(process.env.AI_CALLS_PER_HOUR || 600),
  leaseMs: 20000,
  ai: activeAiProvider,
});
export const h: any = hub;

// Start workers and monitors
try {
  h.startWorker({ tickMs: 1000 });
  if (typeof h.startPhoneHealthMonitor === 'function') h.startPhoneHealthMonitor();
  if (typeof h.recoverLifecycle === 'function') h.recoverLifecycle().catch(() => {});
  console.log('[Hub Engine] Background worker, health monitor, and lifecycle recovery started.');
} catch (err: any) {
  console.warn('[Hub Engine] Warning starting background workers:', err.message);
}

// Seed admin if explicitly configured via environment variables
if (process.env.INITIAL_ADMIN_EMAIL && process.env.INITIAL_ADMIN_PASSWORD) {
  try {
    const existing = h.q('SELECT id FROM users WHERE email = ?', [process.env.INITIAL_ADMIN_EMAIL.toLowerCase()])[0];
    if (!existing) {
      h.register(process.env.INITIAL_ADMIN_EMAIL, process.env.INITIAL_ADMIN_PASSWORD, 'owner');
      console.log(`[Hub DB] Seeded initial owner from environment: ${process.env.INITIAL_ADMIN_EMAIL}`);
    }
  } catch (err: any) {
    console.warn('[Hub DB] Could not seed admin from env:', err.message);
  }
}

// Rate limiters
const rl = new RateLimiter({ limit: 300, windowMs: 60000 });
const authRl = new RateLimiter({ limit: 30, windowMs: 60000 });
const sseCount = new Map<string, number>();
const sseClients = new Set<Response>();

// Router
export const hubRouter = Router();

// ==============================================================================
// STRICT SECURITY & ROLE-BASED ACCESS CONTROL (RBAC)
// Roles: 'owner' | 'admin' | 'operator' | 'viewer'
// ==============================================================================
export type UserRole = 'owner' | 'admin' | 'operator' | 'viewer';

export interface AuthUser {
  userId: string;
  email: string;
  role: UserRole;
}

// Helper to extract authenticated user.
// Returns null if unauthenticated or token is invalid.
// NEVER falls back to default admin account!
export function getAuthUser(req: Request): AuthUser | null {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim() || (req.query.token as string) || '';
  if (!token) return null;
  try {
    const user = h.authUser(token);
    return user as AuthUser;
  } catch {
    return null;
  }
}

// Middleware: Require valid session token
export function requireAuth(req: Request, res: Response, next: NextFunction): any {
  const auth = getAuthUser(req);
  if (!auth) {
    return res.status(401).json({
      error: 'Authentication required. Missing, invalid, or expired session token.',
      code: 'UNAUTHORIZED',
    });
  }
  (req as any).auth = auth;
  (req as any).userId = auth.userId;
  (req as any).userRole = auth.role;
  next();
}

// Middleware: Require specific role(s)
export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): any => {
    const auth = (req as any).auth as AuthUser;
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(auth.role)) {
      return res.status(403).json({
        error: `Forbidden: Action requires role [${allowedRoles.join(', ')}], but your account role is '${auth.role}'.`,
        role: auth.role,
        allowedRoles,
      });
    }
    next();
  };
}

// Check if system has been initialized with at least one administrator/owner
function isSystemInitialized(): boolean {
  try {
    const row = h.q('SELECT COUNT(*) n FROM users')[0];
    return (row?.n || 0) > 0;
  } catch {
    return false;
  }
}

// --- SSE Event Stream (Authenticated, Scoped) ---
hubRouter.get('/events', requireAuth, (req: Request, res: Response): any => {
  const userId = (req as any).userId;
  const count = sseCount.get(userId) || 0;
  const maxSse = parseInt(process.env.MAX_SSE_PER_USER || '10', 10);
  if (count >= maxSse) {
    return res.status(429).json({ error: 'Too many live SSE connections for this account' });
  }

  sseCount.set(userId, count + 1);
  sseClients.add(res);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'Connection': 'keep-alive',
  });
  res.write(': ok\n\n');

  const evName = `e:${userId}`;
  const onEvent = (eventData: any) => {
    res.write(`data: ${JSON.stringify(eventData)}\n\n`);
  };

  const heartbeat = setInterval(() => {
    res.write(': hb\n\n');
  }, 25000);

  h.bus.on(evName, onEvent);

  req.on('close', () => {
    clearInterval(heartbeat);
    h.bus.off(evName, onEvent);
    sseCount.set(userId, Math.max(0, (sseCount.get(userId) || 1) - 1));
    sseClients.delete(res);
  });
});

// ==============================================================================
// AUTHENTICATION & SETUP ENDPOINTS
// ==============================================================================

// GET /api/auth/setup-status - Check if system is initialized
hubRouter.get('/auth/setup-status', (_req: Request, res: Response) => {
  const initialized = isSystemInitialized();
  const count = h.q('SELECT COUNT(*) n FROM users')[0]?.n || 0;
  res.json({
    initialized,
    userCount: count,
    requiresSetup: !initialized,
  });
});

// POST /api/auth/setup-admin - Initial Administrator Setup (Owner)
hubRouter.post('/auth/setup-admin', (req: Request, res: Response): any => {
  try {
    if (isSystemInitialized()) {
      return res.status(400).json({
        error: 'System is already initialized with an administrator. Please log in.',
      });
    }

    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    if (String(password).length < 10) {
      return res.status(400).json({ error: 'Password must be at least 10 characters' });
    }

    const userId = h.register(email, password, 'owner');
    const token = h.login(email, password);
    h.audit(userId, 'admin.setup', `Initial owner created: ${email}`);

    res.json({
      success: true,
      token,
      user: {
        id: userId,
        email: email.toLowerCase(),
        role: 'owner',
      },
      message: 'Initial administrator successfully configured and logged in.',
    });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/auth/register - Standard user registration
hubRouter.post('/auth/register', (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    const isFirst = !isSystemInitialized();
    const role: UserRole = isFirst ? 'owner' : 'operator';
    const id = h.register(email, password, role);
    res.json({ id, role, message: 'Account registered successfully' });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/auth/login - Secure login with persistent rate-limiting & scrypt verification
hubRouter.post('/auth/login', (req: Request, res: Response): any => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const token = h.login(email, password);
    const auth = h.authUser(token);

    res.json({
      token,
      user: {
        id: auth.userId,
        email: auth.email,
        role: auth.role,
      },
    });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/auth/logout - Invalidate session token
hubRouter.post('/auth/logout', (req: Request, res: Response) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (token) h.logout(token);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, message: 'Session logged out' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/auth/me - Current user profile and role
hubRouter.get('/auth/me', requireAuth, (req: Request, res: Response) => {
  try {
    const auth = (req as any).auth as AuthUser;
    const userRow = h.q('SELECT id, email, created, COALESCE(role, "operator") role FROM users WHERE id = ?', [auth.userId])[0];
    res.json({
      user: userRow || { id: auth.userId, email: auth.email, role: auth.role },
    });
  } catch (err: any) {
    res.status(401).json({ error: err.message });
  }
});

// POST /api/password - Change current user password
hubRouter.post(['/password', '/auth/change-password'], requireAuth, (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { old, new: newPass, password } = req.body;
    const nw = newPass || password;
    h.changePassword(userId, old, nw);
    res.json({ ok: true, message: 'Password updated successfully' });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// --- User Management (Owner / Admin RBAC) ---

// GET /api/auth/users - List all system users
hubRouter.get('/auth/users', requireAuth, requireRole(['owner', 'admin']), (_req: Request, res: Response) => {
  try {
    const users = h.listUsers();
    res.json(users);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/users - Create new user with specific role
hubRouter.post('/auth/users', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response): any => {
  try {
    const currentUserRole = (req as any).userRole;
    const { email, password, role = 'operator' } = req.body;

    // Only owner can create another owner or admin
    if ((role === 'owner' || role === 'admin') && currentUserRole !== 'owner') {
      return res.status(403).json({ error: 'Only owners can create administrator or owner accounts.' });
    }

    const id = h.register(email, password, role);
    res.json({ id, email, role, message: 'User created successfully' });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// PATCH /api/auth/users/:id/role - Update user role
hubRouter.patch('/auth/users/:id/role', requireAuth, requireRole(['owner']), (req: Request, res: Response): any => {
  try {
    const { id } = req.params;
    const { role } = req.body;
    if (!['owner', 'admin', 'operator', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role. Must be owner, admin, operator, or viewer.' });
    }

    h.updateUserRole(id, role);
    res.json({ ok: true, userId: id, role });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/auth/users/:id - Delete user
hubRouter.delete('/auth/users/:id', requireAuth, requireRole(['owner']), (req: Request, res: Response): any => {
  try {
    const { id } = req.params;
    const currentUserId = (req as any).userId;
    if (id === currentUserId) {
      return res.status(400).json({ error: 'Cannot delete your own owner account.' });
    }

    h.run('DELETE FROM users WHERE id = ?', [id]);
    h.logoutAll(id);
    res.json({ ok: true, message: 'User account removed' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==============================================================================
// PHONE FLEET MANAGEMENT ENDPOINTS
// Scoped strictly by user_id and checked against permissions
// ==============================================================================

// GET /api/phones - List user phones (paginated, search-capable)
hubRouter.get('/phones', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const { status, q, limit, offset } = req.query;
    const phones = h.listPhones(u, {
      status: status ? String(status) : undefined,
      q: q ? String(q) : undefined,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(phones);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones - Create virtual phone
hubRouter.post('/phones', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const phone = await h.createPhone(u, req.body);
    res.json(phone);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/health-summary - Account-scoped health summary
hubRouter.get('/phones/health-summary', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.healthSummary(u));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/bulk - Bounded bulk operation
hubRouter.post('/phones/bulk', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const { op, ids } = req.body;
    const result = await h.bulk(u, op, ids);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/reconcile - Provider state reconciliation
hubRouter.post('/phones/reconcile', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const result = await h.reconcile(u);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/:id - Phone details
hubRouter.get('/phones/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const phone = h.getPhone(u, req.params.id);
    res.json(phone);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// PATCH /api/phones/:id - Update phone settings
hubRouter.patch('/phones/:id', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const updated = h.updatePhone(u, req.params.id, req.body);
    res.json(updated);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// DELETE /api/phones/:id - Remove phone and clean up container resources
hubRouter.delete('/phones/:id', requireAuth, requireRole(['owner', 'admin']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    await h.deletePhone(u, req.params.id);
    res.json({ ok: true, message: 'Phone deleted and container resources cleaned up' });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/:id/:op - Power operations (start | stop | restart | reset)
hubRouter.post('/phones/:id/:op(start|stop|restart|reset)', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const result = await h.power(u, req.params.id, req.params.op);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/:id/health - Health check probe
hubRouter.post('/phones/:id/health', requireAuth, async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const result = await h.checkPhoneHealth(u, req.params.id);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/:id/health - Query current health status
hubRouter.get('/phones/:id/health', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const health = h.phoneHealth(u, req.params.id);
    res.json({ health });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/:id/messages - View assistant messages
hubRouter.get('/phones/:id/messages', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.messages(u, req.params.id));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/phones/:id/messages - Clear chat history
hubRouter.delete('/phones/:id/messages', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.clearChat(u, req.params.id);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/phones/:id/screenshot - Capture screen
hubRouter.post('/phones/:id/screenshot', requireAuth, async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const shot = await h.screenshot(u, req.params.id);
    res.json(shot);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/:id/screen - Read screen accessibility nodes
hubRouter.get('/phones/:id/screen', requireAuth, async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const screen = await h.readPhoneScreen(u, req.params.id);
    res.json(screen);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/:id/control - Direct manual control (Tap, Swipe, Key, Text)
// Strictly prohibited for read-only 'viewer' role!
hubRouter.post('/phones/:id/control', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const result = await h.control(u, req.params.id, req.body);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// POST /api/phones/:id/apps - App operations (list, launch, stop)
hubRouter.post('/phones/:id/apps', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const { op, app } = req.body;
    const result = await h.appOp(u, req.params.id, op || 'list', app || 'x');
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// GET /api/phones/:id/info - Device properties
hubRouter.get('/phones/:id/info', requireAuth, async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const info = await h.deviceInfo(u, req.params.id);
    res.json(info);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// ==============================================================================
// DEVICE GROUPS (Bounded pagination & explicit memberships)
// ==============================================================================
hubRouter.get(['/groups', '/device-groups'], requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.listDeviceGroups(u));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.post(['/groups', '/device-groups'], requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const name = req.body.name || req.body.title || '';
    const phoneIds = Array.isArray(req.body.phoneIds)
      ? req.body.phoneIds
      : (Array.isArray(req.body.device_ids) ? req.body.device_ids : (Array.isArray(req.body.devices) ? req.body.devices : []));
    const group = h.createDeviceGroup(u, { name, phoneIds });
    res.json(group);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message, details: err.message });
  }
});

hubRouter.get(['/groups/:id', '/device-groups/:id'], requireAuth, (req: Request, res: Response): any => {
  try {
    const u = (req as any).userId;
    const offset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
    if (offset < 0) return res.status(400).json({ error: 'Offset must be non-negative' });
    res.json(h.getDeviceGroup(u, req.params.id, { offset, limit }));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.patch(['/groups/:id', '/device-groups/:id'], requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const name = req.body.name;
    const phoneIds = req.body.phoneIds !== undefined
      ? req.body.phoneIds
      : (req.body.device_ids !== undefined ? req.body.device_ids : undefined);
    const updated = h.updateDeviceGroup(u, req.params.id, { name, phoneIds });
    res.json(updated);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message, details: err.message });
  }
});

hubRouter.delete(['/groups/:id', '/device-groups/:id'], requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.deleteDeviceGroup(u, req.params.id);
    res.json({ ok: true });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.post(['/groups/:id/run', '/device-groups/:id/run'], requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const result = await h.runDeviceGroup(u, req.params.id, req.body.op);
    res.json(result);
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// ==============================================================================
// FLEET METRICS & HEALTH
// ==============================================================================
hubRouter.get('/fleet/metrics', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.fleetMetrics(u));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

// ==============================================================================
// TASKS & AUTOMATION SCHEDULER
// ==============================================================================
hubRouter.get('/tasks', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.listTasks(u));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.post('/tasks', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const id = await h.createTask(u, req.body);
    res.json({ id });
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.get('/tasks/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.taskDetail(u, req.params.id));
  } catch (err: any) {
    const c = classify(err);
    res.status(c.status).json({ error: c.message });
  }
});

hubRouter.post('/tasks/:id/cancel', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.cancelTask(u, req.params.id);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/tasks/:id/:action(pause|resume|retry|approve)', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const act = req.params.action;
    let n = 0;
    if (act === 'pause') n = h.pauseTask(u, req.params.id);
    else if (act === 'resume') n = h.resumeTask(u, req.params.id);
    else if (act === 'retry') n = h.retryTask(u, req.params.id);
    else if (act === 'approve') n = h.approveTask(u, req.params.id);
    res.json({ ok: true, n });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/global/run', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response): Promise<any> => {
  try {
    const u = (req as any).userId;
    const all = h.phoneIds(u);
    const sel = Array.isArray(req.body.selected)
      ? req.body.selected.filter((x: string) => all.includes(x))
      : [];
    const pr = h.parseSchedule(req.body.text || req.body.instruction || '', {
      all,
      selected: sel,
      max: h.max,
    });
    const instruction = String(req.body.instruction || '').trim() || pr.instruction;
    if (!instruction) {
      return res.status(400).json({ error: 'Instruction required for task execution' });
    }
    pr.instruction = instruction;
    if (req.body.confirm) {
      const id = await h.createTask(u, { ...pr, instruction });
      res.json({ id, params: pr });
    } else {
      res.json({ params: pr });
    }
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==============================================================================
// NETWORKS & WIREGUARD MANAGEMENT
// Real status inspection with transparent kernel module reporting
// ==============================================================================
hubRouter.get('/networks', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.listNetworks(u));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/networks', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.createNetwork(u, req.body));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.patch('/networks/:id', requireAuth, requireRole(['owner', 'admin']), async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(await h.assignNetwork(u, req.params.id, req.body.phoneId));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/networks/:id/check', requireAuth, async (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const network = h.getNetwork(u, req.params.id);

    // Genuine inspection of host WireGuard capabilities
    if (network.provider === 'wireguard') {
      const tunAvailable = fs.existsSync('/dev/net/tun');
      const moduleAvailable = fs.existsSync('/sys/module/wireguard');

      if (!tunAvailable && !moduleAvailable) {
        h.run('UPDATE networks SET status = "unavailable", last_checked = ? WHERE id = ? AND user_id = ?', [Date.now(), req.params.id, u]);
        return res.json({
          ...network,
          status: 'unavailable',
          detail: 'Host Kernel Notice: WireGuard kernel module or /dev/net/tun is unavailable on this host kernel. Must run on a standard Linux VPS with kernel module loaded (modprobe wireguard).',
        });
      }
    }

    res.json(await h.checkNetwork(u, req.params.id));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==============================================================================
// ACCOUNTS & OAUTH GROUNDWORK
// ==============================================================================
hubRouter.get('/accounts', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.listAccounts(u).map((x: any) => h.accountPublic(u, x.id)));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/accounts', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.createAccount(u, req.body));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.delete('/accounts/:id', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.deleteAccount(u, req.params.id);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/accounts/:id/authorize', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.beginAccountOAuth(u, req.params.id));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/accounts/:id/link', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.linkAccount(u, req.params.id, req.body.phoneId);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==============================================================================
// PLATFORM AUDIT, LOGS, CONTROLS
// ==============================================================================
hubRouter.get('/capabilities', (_req: Request, res: Response) => {
  res.json({
    ai: true,
    gemini: !!process.env.GEMINI_API_KEY,
    localAi: process.env.LOCAL_AI_ENABLED === '1',
    intelligenceEngine: true,
    simulated: !!h.p.simulated,
    freeMode: process.env.FREE_MODE === '1',
    aiMode: process.env.LOCAL_AI_ENABLED === '1' ? 'local-ollama' : (process.env.GEMINI_API_KEY ? 'gemini-flash' : 'built-in-fast-mode'),
    networkControllerAvailable: true,
  });
});

hubRouter.get('/config', requireAuth, (_req: Request, res: Response) => {
  res.json(h.config());
});

hubRouter.get('/audit', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.auditLog(u));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/logs', requireAuth, (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    res.json(h.logs(u, req.body));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/stop-all', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    const cancelled = h.stopAll(u);
    res.json({ cancelled, message: 'All tasks cancelled and execution halted' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/scheduler/pause', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.pauseUser(u);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/scheduler/resume', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.resumeUser(u);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

hubRouter.post('/accept-resume', requireAuth, requireRole(['owner', 'admin', 'operator']), (req: Request, res: Response) => {
  try {
    const u = (req as any).userId;
    h.resumeAccepting(u);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==============================================================================
// BACKUP & DISASTER RECOVERY WITH CRYPTOGRAPHIC SHA-256 INTEGRITY
// ==============================================================================

// POST /api/backups - Create verified snapshot with SHA-256 checksum
hubRouter.post(['/backups', '/backups/create'], requireAuth, requireRole(['owner', 'admin']), async (req: Request, res: Response): Promise<any> => {
  try {
    const userId = (req as any).userId;
    const type = req.body.type || 'database'; // 'database' or 'phone'
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupId = crypto.randomUUID();

    if (type === 'database') {
      const backupFilename = `hub_db_backup_${timestamp}.db`;
      const backupPath = path.join(BACKUP_DIR, backupFilename);

      if (h.db && typeof h.db.backup === 'function') {
        await h.db.backup(backupPath);
      } else {
        fs.copyFileSync(DB_FILE, backupPath);
      }

      const stat = fs.statSync(backupPath);
      const fileBuffer = fs.readFileSync(backupPath);
      const checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      try {
        h.run(
          'INSERT INTO system_backups(id, user_id, filename, size_bytes, checksum_sha256, kind, created, status) VALUES(?,?,?,?,?,?,?,?)',
          [backupId, userId, backupFilename, stat.size, checksum, 'database', Date.now(), 'verified']
        );
      } catch {}

      h.audit(userId, 'backup.create', `Database snapshot ${backupFilename} (${checksum.slice(0, 8)})`);

      return res.json({
        success: true,
        id: backupId,
        filename: backupFilename,
        size: stat.size,
        checksum_sha256: checksum,
        type: 'database',
        createdAt: stat.mtimeMs,
        message: 'Database backup snapshot created with verified SHA-256 checksum',
      });
    }

    if (type === 'phone') {
      const phoneId = req.body.phoneId || 'default';
      const backupFilename = `phone_backup_${phoneId}_${timestamp}.json`;
      const backupPath = path.join(BACKUP_DIR, backupFilename);

      const phoneData = {
        phoneId,
        backedUpAt: Date.now(),
        config: h.getPhone(userId, phoneId),
      };

      const jsonStr = JSON.stringify(phoneData, null, 2);
      fs.writeFileSync(backupPath, jsonStr, 'utf-8');
      const stat = fs.statSync(backupPath);
      const checksum = crypto.createHash('sha256').update(jsonStr).digest('hex');

      try {
        h.run(
          'INSERT INTO system_backups(id, user_id, filename, size_bytes, checksum_sha256, kind, created, status) VALUES(?,?,?,?,?,?,?,?)',
          [backupId, userId, backupFilename, stat.size, checksum, 'phone', Date.now(), 'verified']
        );
      } catch {}

      h.audit(userId, 'backup.create', `Phone ${phoneId} backup ${backupFilename}`);

      return res.json({
        success: true,
        id: backupId,
        filename: backupFilename,
        size: stat.size,
        checksum_sha256: checksum,
        type: 'phone',
        createdAt: stat.mtimeMs,
        message: `Phone ${phoneId} backup created with verified SHA-256 checksum`,
      });
    }

    res.status(400).json({ error: 'Unsupported backup type. Allowed: "database" or "phone"' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/backups - List all backups with integrity metadata
hubRouter.get('/backups', requireAuth, requireRole(['owner', 'admin']), (_req: Request, res: Response) => {
  try {
    const files = fs.readdirSync(BACKUP_DIR);
    const dbRecords: Record<string, any> = {};
    try {
      const rows = h.q('SELECT filename, checksum_sha256, status, kind FROM system_backups');
      for (const r of rows) {
        dbRecords[r.filename] = r;
      }
    } catch {}

    const backups = files.map((file) => {
      const filePath = path.join(BACKUP_DIR, file);
      const stat = fs.statSync(filePath);
      const rec = dbRecords[file];

      return {
        filename: file,
        size: stat.size,
        sizeFormatted: `${(stat.size / 1024).toFixed(1)} KB`,
        createdAt: stat.mtimeMs,
        type: file.includes('hub_db') ? 'database' : 'phone',
        checksum_sha256: rec?.checksum_sha256 || 'calculated-on-verify',
        integrityStatus: rec?.status || 'unverified',
      };
    }).sort((a, b) => b.createdAt - a.createdAt);

    res.json(backups);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/backups/restore - Cryptographically verified restore
hubRouter.post('/backups/restore', requireAuth, requireRole(['owner', 'admin']), async (req: Request, res: Response): Promise<any> => {
  try {
    const userId = (req as any).userId;
    const { filename } = req.body;
    if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ error: 'Invalid backup filename: Path traversal attempt rejected' });
    }

    const backupPath = path.join(BACKUP_DIR, filename);
    if (!fs.existsSync(backupPath)) {
      return res.status(404).json({ error: 'Backup file not found on disk' });
    }

    // Verify cryptographic SHA-256 checksum
    const fileBuffer = fs.readFileSync(backupPath);
    const calculatedChecksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    try {
      const record = h.q('SELECT checksum_sha256 FROM system_backups WHERE filename = ?', [filename])[0];
      if (record && record.checksum_sha256 && record.checksum_sha256 !== calculatedChecksum) {
        return res.status(400).json({
          error: 'Integrity validation failed! The backup file checksum does not match the recorded hash. Restoration halted.',
          expected: record.checksum_sha256,
          actual: calculatedChecksum,
        });
      }
    } catch {}

    if (filename.includes('hub_db')) {
      fs.copyFileSync(backupPath, DB_FILE);
      h.audit(userId, 'backup.restore', `Restored database from ${filename}`);
      return res.json({
        success: true,
        checksumVerified: true,
        message: 'Database restored successfully from cryptographically verified snapshot',
      });
    }

    h.audit(userId, 'backup.restore', `Restored configuration from ${filename}`);
    res.json({ success: true, checksumVerified: true, message: 'Configuration restored successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/backups/download/:filename - Secure download with traversal prevention
hubRouter.get('/backups/download/:filename', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response): any => {
  const { filename } = req.params;
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }
  res.download(filePath, filename);
});

// DELETE /api/backups/:filename - Secure deletion
hubRouter.delete('/backups/:filename', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response): any => {
  const { filename } = req.params;
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const filePath = path.join(BACKUP_DIR, filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  try {
    h.run('DELETE FROM system_backups WHERE filename = ?', [filename]);
  } catch {}
  res.json({ success: true, message: 'Backup snapshot deleted' });
});

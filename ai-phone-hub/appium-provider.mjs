// AppiumProvider: drives REAL devices at Appium/WebDriver device clouds
// (BrowserStack App Automate, Sauce Labs Real Device Cloud, LambdaTest and
// compatible services) through the standard W3C WebDriver protocol plus the
// Appium extension endpoints those clouds expose.
//
// Honest semantics (see PROVIDER.md):
//  - A "device" is a cloud SESSION. Sessions are rented by the minute and
//    END: when the session is deleted or expires, the device and everything
//    on it are gone. persistent=false, and the label says so.
//  - There is no power API for a session: it is "running" from creation.
//    stopDevice() only parks the hub's view (a local stopped flag — the
//    cloud session keeps existing and billing); startDevice() un-parks it
//    after verifying the session is still alive. deleteDevice() ends the
//    session for real (idempotent).
//  - Apps are installed by putting the app in the session capabilities
//    (APPIUM_CAPS "app") BEFORE the session is created — a generic Appium
//    session has no honest install/uninstall/list API, so those methods
//    throw clear errors and capabilities() declares install:false.
//  - readScreen IS offered: Appium's /source returns the UI hierarchy as
//    XML on Android and iOS, parsed here into the hub's {text, elements}
//    shape. That is what makes this provider useful for the account-test
//    workflow engine (workflows/account-test.mjs) against real devices —
//    e.g. under the open-source programmes of the device clouds.
//  - Credentials: APPIUM_HUB_URL may embed user:password (the clouds'
//    documented hub URL form). The URL and its credentials are NEVER
//    logged and never included in an error message: every error passes
//    through a redactor that replaces the raw URL, the userinfo and the
//    password with a credential-free form.
//
// STATUS: implemented 2026-11-27 from the W3C WebDriver + Appium protocol
// documentation and TESTED ONLY against a local stub WebDriver server
// (appium.test.mjs). It has NOT been run against a live device cloud — no
// account credentials were available in the development environment.
// Cloud-specific quirks (capability names, session timeouts, which
// extension endpoints a given cloud enables) may need tuning on first use.
import { AndroidProvider, AndroidProviderFactory } from './provider.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const PREFIX = 'appium:';

/** Credential-free rendering of a hub URL for errors/logs. */
export function redactAppiumUrl(raw) {
  try {
    const u = new URL(String(raw));
    const auth = (u.username || u.password) ? '***:***@' : '';
    return `${u.protocol}//${auth}${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch { return '(unparseable APPIUM_HUB_URL)'; }
}

function decodeEntities(s) {
  return String(s)
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

/**
 * Tolerant parser for Appium page source (no dependencies). Android source
 * is an XML tree of view classes; iOS source is an XML tree of
 * XCUIElementType* nodes. Both carry the attributes this extracts:
 * text, content-desc (Android) / label+name (iOS fallbacks for desc),
 * bounds="[x1,y1][x2,y2]" (Android) or x/y/width/height (iOS), clickable /
 * enabled. Returns {text, elements:[{text, desc, bounds, clickable}]} —
 * only nodes with a usable bounds rectangle become elements; `text` is
 * every visible text/desc value joined with newlines.
 */
export function parseAppiumSource(xml) {
  const src = String(xml || '');
  const elements = [];
  const texts = [];
  const tagRe = /<([A-Za-z0-9_.$-]+)((?:\s+[A-Za-z0-9_.:-]+\s*=\s*"[^"]*")*)\s*\/?>/g;
  let m;
  while ((m = tagRe.exec(src)) !== null) {
    const attrs = {};
    const attrRe = /([A-Za-z0-9_.:-]+)\s*=\s*"([^"]*)"/g;
    let a;
    while ((a = attrRe.exec(m[2])) !== null) attrs[a[1]] = decodeEntities(a[2]);
    const text = attrs.text || '';
    const desc = attrs['content-desc'] || attrs.label || attrs.name || '';
    if (text) texts.push(text);
    if (desc && desc !== text) texts.push(desc);
    let bounds = null;
    const b = /^\s*\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]\s*$/.exec(attrs.bounds || '');
    if (b) bounds = [Number(b[1]), Number(b[2]), Number(b[3]), Number(b[4])];
    else if (['x', 'y', 'width', 'height'].every(k => /^-?\d+(\.\d+)?$/.test(attrs[k] || ''))) {
      const x = Math.round(Number(attrs.x)), y = Math.round(Number(attrs.y));
      bounds = [x, y, x + Math.round(Number(attrs.width)), y + Math.round(Number(attrs.height))];
    }
    if (!bounds) continue; // containers/roots without geometry are not actionable elements
    elements.push({
      text, desc, bounds,
      clickable: attrs.clickable === 'true' || attrs.clickable === '1' || /button/i.test(m[1]),
    });
  }
  return { text: texts.join('\n'), elements };
}

export class AppiumProvider extends AndroidProvider {
  name = 'appium';
  simulated = false;
  persistent = false; // cloud sessions end; device state does not survive them
  label = 'REAL DEVICES — APPIUM CLOUD (session-based, not persistent)';

  constructor({ hubUrl, caps = {}, fetchImpl = null, sessionTimeoutMs = 0 } = {}) {
    super();
    if (!hubUrl) throw new Error('Appium provider is not configured: set APPIUM_HUB_URL to your device cloud\'s Appium hub URL (it may embed user:password — it is never logged)');
    let u;
    try { u = new URL(String(hubUrl)); } catch { throw new Error('Appium provider is not configured: APPIUM_HUB_URL is not a valid URL'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('Appium provider is not configured: APPIUM_HUB_URL must be http(s)');
    // Credentials travel ONLY in the Authorization header: the request URL
    // is rebuilt without userinfo (Node's fetch refuses credential-bearing
    // URLs outright, and a bare URL is one less place credentials can leak).
    this.base = `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
    this.rawHubUrl = String(hubUrl).replace(/\/+$/, '');
    this.redactedBase = redactAppiumUrl(hubUrl);
    this.username = u.username ? decodeURIComponent(u.username) : '';
    this.password = u.password ? decodeURIComponent(u.password) : '';
    this.authHeader = (this.username || this.password)
      ? 'Basic ' + Buffer.from(`${this.username}:${this.password}`).toString('base64') : null;
    if (caps === null || typeof caps !== 'object' || Array.isArray(caps)) throw new Error('APPIUM_CAPS must be a JSON object of W3C/Appium capabilities');
    this.caps = { ...caps };
    this.fetch = fetchImpl || globalThis.fetch;
    this.timeoutMs = Number(sessionTimeoutMs) > 0 ? Number(sessionTimeoutMs) : 120000;
    this.sessions = new Map(); // sessionId -> {fg, stopped}
  }

  /* ------------------------------ plumbing ------------------------------ */
  // Strip anything credential-shaped from a message: the raw hub URL (as
  // configured, with userinfo), its userinfo and the bare password must
  // never reach an error or a log.
  #clean(msg) {
    let s = String(msg ?? '');
    if (this.rawHubUrl) s = s.split(this.rawHubUrl).join(this.redactedBase);
    if (this.password) s = s.split(this.password).join('***');
    if (this.username && this.password) s = s.split(`${this.username}:${this.password}`).join('***:***');
    return s.slice(0, 300);
  }
  async #req(method, path, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let r;
    try {
      r = await this.fetch(this.base + path, {
        method,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          ...(this.authHeader ? { authorization: this.authHeader } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new Error(`Appium ${method} ${path} failed: ${e.name === 'AbortError' ? `no response within ${this.timeoutMs} ms` : this.#clean(e.message || e)} (hub: ${this.redactedBase})`);
    } finally { clearTimeout(timer); }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const serverMsg = j && j.value && (j.value.message || j.value.error) ? String(j.value.message || j.value.error) : '';
      const err = new Error(`Appium ${method} ${path} failed: HTTP ${r.status}${serverMsg ? ` — ${this.#clean(serverMsg)}` : ''} (hub: ${this.redactedBase})`);
      err.status = r.status;
      throw err;
    }
    return j ? j.value : null;
  }
  #sid(id) {
    const s = String(id || '');
    if (!s.startsWith(PREFIX)) throw new Error('Android provider unavailable: device not found');
    const sessionId = s.slice(PREFIX.length);
    if (!this.sessions.has(sessionId)) throw new Error('Android provider unavailable: device not found');
    return sessionId;
  }
  #unsupported(what, e) {
    return new Error(`${what} is not supported by this Appium endpoint (HTTP ${e.status || '?'} from ${this.redactedBase}). The session itself is fine; this device cloud may not enable that Appium extension. Underlying: ${this.#clean(e.message)}`);
  }

  /* ------------------------------ lifecycle ----------------------------- */
  async createDevice(opts = {}) {
    const extra = (opts && typeof opts.caps === 'object' && opts.caps) ? opts.caps : {};
    const alwaysMatch = { platformName: 'Android', ...this.caps, ...extra };
    const value = await this.#req('POST', '/session', { capabilities: { alwaysMatch } });
    const sessionId = (value && value.sessionId) || null;
    if (!sessionId) throw new Error(`Appium session creation returned no sessionId (hub: ${this.redactedBase}) — check APPIUM_CAPS against your cloud's documentation`);
    this.sessions.set(sessionId, { fg: null, stopped: false });
    return { deviceId: PREFIX + sessionId };
  }
  async startDevice(id) {
    const sid = this.#sid(id);
    // Probe the session itself (getDeviceStatus would report the local
    // parked flag, which is exactly what start is meant to clear).
    try { await this.#req('GET', `/session/${encodeURIComponent(sid)}`); }
    catch (e) {
      if (e.status === 404) throw new Error(`Appium session ${sid} is no longer alive (offline — the cloud session has ended) — cloud sessions end; delete this phone and create a new one`);
      throw e;
    }
    this.sessions.get(sid).stopped = false;
  }
  async stopDevice(id) {
    // No power/suspend API exists for a cloud session. Parking is a local
    // state only — the session (and its billing) continues on the cloud.
    const sid = this.#sid(id);
    this.sessions.get(sid).stopped = true;
  }
  async deleteDevice(id) {
    const s = String(id || '');
    if (!s.startsWith(PREFIX)) return;
    const sid = s.slice(PREFIX.length);
    if (!this.sessions.has(sid)) return; // idempotent
    this.sessions.delete(sid);
    try { await this.#req('DELETE', `/session/${encodeURIComponent(sid)}`); } catch { /* already gone — deletion is idempotent */ }
  }
  async getDeviceStatus(id) {
    const sid = this.#sid(id);
    const rec = this.sessions.get(sid);
    if (rec.stopped) return { state: 'stopped', foreground: null };
    try {
      await this.#req('GET', `/session/${encodeURIComponent(sid)}`);
      return { state: 'running', foreground: rec.fg };
    } catch (e) {
      if (e.status === 404) return { state: 'stopped', foreground: null, detail: 'offline — the Appium session no longer exists (cloud sessions end; create a new device)' };
      return { state: 'unknown', foreground: null, detail: this.#clean(e.message) };
    }
  }
  async resetDevice(id) {
    this.#sid(id);
    throw new Error('resetDevice is not supported for Appium cloud sessions: there is no factory-reset API. Delete the device (which ends the session) and create a new one for a clean device.');
  }
  async healthCheck() {
    try {
      const v = await this.#req('GET', '/status');
      const ready = !v || v.ready !== false;
      return { ok: ready, detail: ready ? `Appium hub reachable (${this.redactedBase})` : `Appium hub reports not ready (${this.redactedBase})` };
    } catch (e) { return { ok: false, detail: this.#clean(e.message) }; }
  }

  /* ----------------------------- observation ---------------------------- */
  async #requireRunning(id) {
    const sid = this.#sid(id);
    if (this.sessions.get(sid).stopped) throw new Error('Device is not running');
    return sid;
  }
  async getScreenshot(id) {
    const sid = await this.#requireRunning(id);
    const value = await this.#req('GET', `/session/${encodeURIComponent(sid)}/screenshot`);
    if (typeof value !== 'string' || value.length < 16) throw new Error('Screenshot failed: the Appium hub returned no image data');
    return { mime: 'image/png', data: value };
  }
  async readScreen(id) {
    const sid = await this.#requireRunning(id);
    const value = await this.#req('GET', `/session/${encodeURIComponent(sid)}/source`);
    if (typeof value !== 'string') throw new Error('Screen reading failed: the Appium hub returned no page source');
    return parseAppiumSource(value);
  }
  async findUiElement(id, query) {
    const screen = await this.readScreen(id);
    const q = String(query || '').toLowerCase();
    if (!q) return { found: false };
    const el = screen.elements.find(e => (e.text && e.text.toLowerCase().includes(q)) || (e.desc && e.desc.toLowerCase().includes(q)));
    if (!el) return { found: false };
    const [x1, y1, x2, y2] = el.bounds;
    return { found: true, bounds: el.bounds, center: { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2) } };
  }

  /* ------------------------------- actions ------------------------------ */
  #pointerActions(moves) {
    return [{
      type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' },
      actions: moves,
    }];
  }
  async executeAction(id, a) {
    const sid = await this.#requireRunning(id);
    const rec = this.sessions.get(sid);
    const i = n => { if (!Number.isInteger(n) || n < 0 || n > 20000) throw new Error('Invalid coordinate'); return n; };
    switch (a && a.type) {
      case 'open_app': {
        const app = String(a.app || '');
        if (!app) throw new Error('open_app needs an app package/bundle id');
        try { await this.#req('POST', `/session/${sid}/appium/device/activate_app`, { appId: app, bundleId: app }); }
        catch (e) { if (e.status === 404 || e.status === 501) throw this.#unsupported('open_app (activate_app)', e); throw e; }
        rec.fg = app.toLowerCase();
        return;
      }
      case 'close_app': {
        const app = String(a.app || '');
        if (!app) throw new Error('close_app needs an app package/bundle id');
        try { await this.#req('POST', `/session/${sid}/appium/device/terminate_app`, { appId: app, bundleId: app }); }
        catch (e) { if (e.status === 404 || e.status === 501) throw this.#unsupported('close_app (terminate_app)', e); throw e; }
        if (rec.fg === app.toLowerCase()) rec.fg = 'launcher';
        return;
      }
      case 'tap': {
        const x = i(a.x), y = i(a.y);
        await this.#req('POST', `/session/${sid}/actions`, {
          actions: this.#pointerActions([
            { type: 'pointerMove', duration: 0, x, y },
            { type: 'pointerDown', button: 0 },
            { type: 'pause', duration: 60 },
            { type: 'pointerUp', button: 0 },
          ]),
        });
        return;
      }
      case 'swipe': {
        const x1 = i(a.x1), y1 = i(a.y1), x2 = i(a.x2), y2 = i(a.y2);
        await this.#req('POST', `/session/${sid}/actions`, {
          actions: this.#pointerActions([
            { type: 'pointerMove', duration: 0, x: x1, y: y1 },
            { type: 'pointerDown', button: 0 },
            { type: 'pointerMove', duration: 250, x: x2, y: y2 },
            { type: 'pointerUp', button: 0 },
          ]),
        });
        return;
      }
      case 'type_text': {
        // POST /session/:id/keys (sendKeys) is the Appium-supported text
        // entry endpoint on both UiAutomator2 and XCUITest. If a cloud
        // disables it, the error says so — text is never "typed" silently.
        const t = String(a.text ?? '');
        if (!t || t.length > 2000) throw new Error('type_text needs 1-2000 characters');
        try { await this.#req('POST', `/session/${sid}/keys`, { value: [...t] }); }
        catch (e) { if (e.status === 404 || e.status === 501) throw this.#unsupported('type_text (sendKeys)', e); throw e; }
        return;
      }
      case 'press_back':
        await this.#req('POST', `/session/${sid}/back`);
        return;
      case 'press_home': {
        // Android: HOME keycode 3 via the Appium device key endpoint.
        try { await this.#req('POST', `/session/${sid}/appium/device/press_keycode`, { keycode: 3 }); }
        catch (e) { if (e.status === 404 || e.status === 501) throw this.#unsupported('press_home (press_keycode; Android-only endpoint)', e); throw e; }
        rec.fg = 'launcher';
        return;
      }
      case 'wait':
        await sleep(Math.max(0, Math.min(60, Number(a.seconds) || 0)) * 1000);
        return;
      case 'screenshot':
        await this.getScreenshot(id);
        return;
      case 'read_screen':
        await this.readScreen(id);
        return;
      default:
        throw new Error('Unsupported action');
    }
  }

  /* -------------------------------- apps -------------------------------- */
  async listApplications(id) {
    this.#sid(id);
    throw new Error('listApplications is not available over a generic Appium session (there is no standard endpoint across device clouds). The apps on the device are the ones in APPIUM_CAPS plus the platform defaults.');
  }
  async installApplication(id, app) {
    this.#sid(id);
    throw new Error(`Cannot install "${String(app).slice(0, 60)}" into a running Appium session: apps are installed by setting APPIUM_CAPS "app" (an app URL/id your cloud accepts) BEFORE session creation — set it and create a new device.`);
  }
  async uninstallApplication(id, app) {
    this.#sid(id);
    throw new Error(`Cannot uninstall "${String(app).slice(0, 60)}" from a running Appium session: the app set is fixed by APPIUM_CAPS at session creation. Delete the device and create a new one with different capabilities.`);
  }

  capabilities() {
    return {
      screenshots: true, accounts: false, networks: false, swipe: true,
      readScreen: true, findUiElement: true, deviceInfo: false,
      install: false, factoryReset: false, destroysDevice: true,
    };
  }
}

AndroidProviderFactory.register('appium', cfg => new AppiumProvider(cfg || {}));

/** Build provider configuration from the environment (used by server.mjs).
 * APPIUM_HUB_URL may embed credentials — they stay in the URL the provider
 * uses for requests and are never logged or echoed in errors. */
export function appiumConfigFromEnv(env = process.env) {
  let caps = {};
  if (env.APPIUM_CAPS) {
    try { caps = JSON.parse(env.APPIUM_CAPS); }
    catch (e) { throw new Error(`APPIUM_CAPS is not valid JSON: ${e.message}`); }
    if (!caps || typeof caps !== 'object' || Array.isArray(caps)) throw new Error('APPIUM_CAPS must be a JSON object of W3C/Appium capabilities');
  }
  return {
    hubUrl: env.APPIUM_HUB_URL || '',
    caps,
    sessionTimeoutMs: Number(env.APPIUM_SESSION_TIMEOUT_MS || 0),
  };
}

/**
 * Account-test workflow engine — legitimate app-testing automation for the
 * operator's OWN apps, sandbox environments, and services that explicitly
 * permit automated testing. See deploy/fleet/ACCOUNT_TESTING.md for scope.
 *
 * A workflow is a fixed, safe vocabulary of steps mapped onto the provider's
 * existing primitives (executeAction / readScreen / getScreenshot). There is
 * deliberately NO arbitrary scripting, NO shell, and NO solver hooks:
 *
 *   {do:'open_app'}                 open workflow.appPackage (or step.app)
 *   {do:'tap', x, y}                tap coordinates
 *   {do:'tap_text', text}           read the screen, find the element whose
 *                                   text/desc matches, tap its centre
 *                                   (fails honestly when the provider cannot
 *                                   read the screen or the text is absent)
 *   {do:'type', text}               type text; {{field}} placeholders are
 *                                   substituted from the test-data record
 *   {do:'wait', ms}                 wait, capped at 10000 ms
 *   {do:'expect_text', text}        verify text is on screen (readScreen);
 *                                   on failure a screenshot is captured and
 *                                   the workflow fails
 *   {do:'screenshot', label}        capture a screenshot under a label
 *   {do:'back'} / {do:'home'}       press back / home
 *
 * HUMAN HANDOFF RULE: every screen this engine reads is scanned for
 * CAPTCHA / human-verification markers ('captcha', 'verify you are human',
 * 'security check', 'otp', 'verification code'). On a match the workflow
 * STOPS immediately with status 'human_handoff_required' and the matched
 * marker. The engine never attempts to solve, dismiss or bypass a
 * verification challenge — a human takes over from there.
 *
 * Test identities are synthetic and clearly labelled (names prefixed
 * 'Fleet Test', emails at example.invalid — a domain that can never receive
 * mail). They exist for sandbox/own-app registration-form testing, never
 * for real third-party signups.
 *
 * RECORDING + REPLAY (fleet v4): run with {record:true} and the result
 * carries a `recording` — the normalised steps that were actually
 * executed, with runtime data resolved (a tap_text step records the x/y
 * it really tapped) but secrets NEVER resolved (a type step records its
 * original {{field}} placeholders, not the substituted values).
 * replayWorkflow() re-executes a recording, typically against a fresh
 * test identity, under exactly the same rules — including the human
 * handoff rule.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const HANDOFF_MARKERS = [
  { marker: 'captcha', re: /captcha/i },
  { marker: 'verify you are human', re: /verify you are human/i },
  { marker: 'security check', re: /security check/i },
  { marker: 'otp', re: /\botp\b/i },
  { marker: 'verification code', re: /verification code/i },
];

export const MAX_WAIT_MS = 10000;

class HandoffSignal extends Error {
  constructor(marker) { super(`Human verification required (marker: ${marker})`); this.marker = marker; }
}

/** Scan one readScreen result for human-verification markers. Returns the
 * matched marker string, or null. Exported for tests and reuse. */
export function findHandoffMarker(screen) {
  if (!screen || typeof screen !== 'object') return null;
  const parts = [String(screen.text || '')];
  for (const el of Array.isArray(screen.elements) ? screen.elements : []) {
    if (el) { parts.push(String(el.text || '')); parts.push(String(el.desc || '')); }
  }
  const hay = parts.join('\n');
  for (const { marker, re } of HANDOFF_MARKERS) if (re.test(hay)) return marker;
  return null;
}

/* ------------------------------ test data ------------------------------ */
export class TestDataStore {
  /** In-memory store; pass {file} to also persist records as JSON (0600). */
  constructor({ file = null } = {}) {
    this.file = file;
    this.records = new Map();
    if (file) {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const r of data.records || []) if (r && r.id) this.records.set(String(r.id), r);
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(path.resolve(this.file)), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ records: [...this.records.values()] }, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  /**
   * Create a clearly-labelled synthetic test identity. Any field may be
   * overridden (string values only); extra string fields are kept so
   * workflows can substitute custom {{fields}}.
   */
  create(overrides = {}) {
    const suffix = crypto.randomBytes(3).toString('hex');
    const rec = {
      id: `td-${suffix}`,
      firstName: 'Fleet',
      lastName: 'Test',
      name: `Fleet Test ${suffix}`,
      username: `fleettest${suffix}`,
      email: `fleet-test-${suffix}@example.invalid`,
      password: `Fleet-Test-${crypto.randomBytes(4).toString('hex')}!`,
    };
    if (overrides && typeof overrides === 'object') {
      for (const [k, v] of Object.entries(overrides)) {
        if (k === 'id') continue;
        if (typeof v === 'string') rec[k] = v.slice(0, 200);
      }
    }
    this.records.set(rec.id, rec);
    this.#save();
    return { ...rec };
  }
  get(id) { const r = this.records.get(String(id)); return r ? { ...r } : null; }
  list() { return [...this.records.values()].map(r => ({ ...r })); }
}

/* ------------------------------- engine -------------------------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));

function substitute(text, record) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (m, field) => {
    if (!record || !(field in record)) throw new Error(`Unknown test-data field "{{${field}}}" — the test-data record has: ${record ? Object.keys(record).join(', ') : '(none)'}`);
    return String(record[field]);
  });
}

async function readScreenChecked(provider, deviceId) {
  if (typeof provider.readScreen !== 'function') throw new Error('Screen reading is not supported by this provider');
  const caps = typeof provider.capabilities === 'function' ? provider.capabilities() : {};
  if (caps && caps.readScreen === false) throw new Error('Screen reading is not supported by this provider');
  const screen = await provider.readScreen(deviceId);
  const marker = findHandoffMarker(screen);
  if (marker) throw new HandoffSignal(marker);
  return screen;
}

function elementMatches(el, target) {
  const t = target.toLowerCase();
  const text = String(el?.text || '').toLowerCase();
  const desc = String(el?.desc || '').toLowerCase();
  return { hit: text.includes(t) || desc.includes(t), exact: text === t || desc === t };
}

/**
 * Run one account-test workflow against a provider device.
 *
 * @param {object} provider an AndroidProvider (executeAction/readScreen/getScreenshot)
 * @param {string} deviceId the PROVIDER device id (already resolved/owned by the caller)
 * @param {object} workflow {appPackage, steps:[...], testData?:{...}|{id}}
 * @param {TestDataStore} [testDataStore] store for the test identity; an
 *   ephemeral in-memory one is used when omitted. If workflow.testData.id
 *   names an existing record it is reused; otherwise a fresh record is
 *   created from workflow.testData as overrides.
 * @param {object} [options] {record?:boolean} — with record:true the
 *   result also carries `recording` ({appPackage, steps}) for
 *   replayWorkflow(): the executed steps, normalised (see header).
 * @returns {Promise<{status:'passed'|'failed'|'human_handoff_required',
 *   marker?:string, appPackage, deviceId, testData:{id,email,name,username},
 *   steps:Array<{step:object, ok:boolean, detail:string}>,
 *   screenshots:string[], startedAt:string, finishedAt:string,
 *   recording?:{appPackage, steps:Array<object>}}>}
 */
export async function runAccountTestWorkflow(provider, deviceId, workflow, testDataStore, options = {}) {
  const startedAt = new Date().toISOString();
  const wf = workflow && typeof workflow === 'object' ? workflow : {};
  const steps = Array.isArray(wf.steps) ? wf.steps : [];
  const store = testDataStore || new TestDataStore();
  let record = null;
  if (wf.testData && typeof wf.testData === 'object' && wf.testData.id) record = store.get(wf.testData.id);
  if (!record) record = store.create(wf.testData && typeof wf.testData === 'object' ? wf.testData : {});

  const out = {
    status: 'passed',
    appPackage: wf.appPackage ? String(wf.appPackage) : null,
    deviceId: String(deviceId),
    testData: { id: record.id, email: record.email, name: record.name, username: record.username },
    steps: [],
    screenshots: [],
    startedAt,
    finishedAt: null,
  };
  const recordRun = !!(options && options.record);
  const recordingSteps = [];
  const finish = (status, marker) => {
    out.status = status;
    if (marker) out.marker = marker;
    // The recording covers the steps that were actually executed (all of
    // them on a pass; the prefix up to the stop point on a failure or
    // handoff), so a replay never pretends to repeat steps that never ran.
    if (recordRun) out.recording = { appPackage: out.appPackage, steps: recordingSteps };
    out.finishedAt = new Date().toISOString();
    return out;
  };
  if (!steps.length) {
    out.steps.push({ step: { do: '(none)' }, ok: false, detail: 'Workflow has no steps' });
    return finish('failed');
  }

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] && typeof steps[i] === 'object' ? steps[i] : {};
    const entry = { step, ok: false, detail: '' };
    out.steps.push(entry);
    let recStep = null; // normalised form of this step for the recording
    try {
      switch (step.do) {
        case 'open_app': {
          const app = step.app || wf.appPackage;
          if (!app) throw new Error('open_app step has no app (and the workflow has no appPackage)');
          await provider.executeAction(deviceId, { type: 'open_app', app: String(app) });
          entry.detail = `opened ${String(app)}`;
          recStep = { do: 'open_app', app: String(app) };
          break;
        }
        case 'tap': {
          const x = Number(step.x), y = Number(step.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('tap step requires numeric x and y');
          await provider.executeAction(deviceId, { type: 'tap', x, y });
          entry.detail = `tapped ${x},${y}`;
          recStep = { do: 'tap', x, y };
          break;
        }
        case 'tap_text': {
          const target = String(step.text || '');
          if (!target) throw new Error('tap_text step requires text');
          const screen = await readScreenChecked(provider, deviceId);
          const elements = Array.isArray(screen?.elements) ? screen.elements : [];
          const hits = elements
            .map(el => ({ el, ...elementMatches(el, target) }))
            .filter(h => h.hit);
          hits.sort((a, b) => (Number(b.exact) - Number(a.exact)) || (Number(!!b.el.clickable) - Number(!!a.el.clickable)));
          const found = hits[0]?.el;
          if (!found) throw new Error(`tap_text: "${target}" was not found on screen`);
          const b = Array.isArray(found.bounds) ? found.bounds : [];
          if (b.length !== 4 || b.some(v => !Number.isFinite(Number(v)))) throw new Error(`tap_text: element "${target}" has no usable bounds`);
          const cx = Math.round((Number(b[0]) + Number(b[2])) / 2), cy = Math.round((Number(b[1]) + Number(b[3])) / 2);
          await provider.executeAction(deviceId, { type: 'tap', x: cx, y: cy });
          entry.detail = `tapped "${target}" at ${cx},${cy}`;
          // The recording keeps the target text AND the coordinates that
          // were actually tapped, so a replay is deterministic even if the
          // screen layout shifts between runs.
          recStep = { do: 'tap_text', text: target, x: cx, y: cy };
          break;
        }
        case 'type': {
          const raw = String(step.text ?? '');
          if (!raw) throw new Error('type step requires text');
          const text = substitute(raw, record);
          await provider.executeAction(deviceId, { type: 'type_text', text });
          entry.detail = raw.includes('{{') ? 'typed text (test-data fields substituted; values not logged)' : 'typed text';
          // Record the PLACEHOLDERS, never the substituted values: a
          // recording must be replayable against fresh test data and must
          // never become a copy of the test identity's secrets.
          const fields = [...raw.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]);
          recStep = { do: 'type', text: raw, ...(fields.length ? { fields } : {}) };
          break;
        }
        case 'wait': {
          const wanted = Number(step.ms || 0);
          if (!Number.isFinite(wanted) || wanted < 0) throw new Error('wait step requires a non-negative ms');
          const ms = Math.min(wanted, MAX_WAIT_MS);
          await sleep(ms);
          entry.detail = wanted > MAX_WAIT_MS ? `waited ${ms} ms (capped at ${MAX_WAIT_MS})` : `waited ${ms} ms`;
          recStep = { do: 'wait', ms };
          break;
        }
        case 'expect_text': {
          const target = String(step.text || '');
          if (!target) throw new Error('expect_text step requires text');
          const screen = await readScreenChecked(provider, deviceId);
          const inText = String(screen?.text || '').toLowerCase().includes(target.toLowerCase());
          const inElements = (Array.isArray(screen?.elements) ? screen.elements : []).some(el => elementMatches(el, target).hit);
          if (!inText && !inElements) {
            const label = step.label ? String(step.label) : `expect-failed-${i}`;
            try { await provider.getScreenshot(deviceId); out.screenshots.push(label); } catch { /* screenshot is best-effort on the failure path */ }
            throw new Error(`expect_text: "${target}" was not on screen (screenshot captured as "${label}")`);
          }
          entry.detail = `found "${target}" on screen`;
          recStep = { do: 'expect_text', text: target };
          break;
        }
        case 'screenshot': {
          const label = step.label ? String(step.label) : `step-${i}`;
          await provider.getScreenshot(deviceId);
          out.screenshots.push(label);
          entry.detail = `screenshot captured as "${label}"`;
          recStep = { do: 'screenshot', label };
          break;
        }
        case 'back':
          await provider.executeAction(deviceId, { type: 'press_back' });
          entry.detail = 'pressed back';
          recStep = { do: 'back' };
          break;
        case 'home':
          await provider.executeAction(deviceId, { type: 'press_home' });
          entry.detail = 'pressed home';
          recStep = { do: 'home' };
          break;
        default:
          throw new Error(`Unknown workflow step "${String(step.do)}" (allowed: open_app, tap, tap_text, type, wait, expect_text, screenshot, back, home)`);
      }
      entry.ok = true;
      if (recStep) recordingSteps.push(recStep);
    } catch (e) {
      if (e instanceof HandoffSignal) {
        entry.detail = `Human verification detected on screen (marker: ${e.marker}) — workflow stopped for human handoff; nothing was solved or bypassed`;
        return finish('human_handoff_required', e.marker);
      }
      entry.detail = String(e.message || e).slice(0, 300);
      return finish('failed');
    }
  }
  return finish('passed');
}

/* ------------------------------- replay -------------------------------- */
/**
 * Re-execute a recording produced by runAccountTestWorkflow with
 * {record:true}. The recording may be the {appPackage, steps} object from
 * a run result, or a bare steps array.
 *
 * Replay semantics:
 *   - A tap_text step that recorded resolved coordinates replays as a
 *     direct tap at those coordinates (deterministic; the screen is not
 *     re-read for that step). A tap_text step WITHOUT recorded coordinates
 *     replays as a live tap_text, with the handoff scan that implies.
 *   - type steps replay with their original {{field}} placeholders,
 *     substituted from the (typically fresh) test-data record the replay
 *     creates — recorded values are never reused, because none were kept.
 *   - Every screen the replay does read (expect_text, unresolved
 *     tap_text) goes through the same human-handoff scan as a live run.
 *
 * @param {object} [options] {testData?:object, record?:boolean} — testData
 *   overrides for the replay's identity (a fresh one is created when
 *   omitted); record:true records the replay itself.
 * @returns the same result shape as runAccountTestWorkflow.
 */
export async function replayWorkflow(provider, deviceId, recording, testDataStore, options = {}) {
  const rec = recording && typeof recording === 'object' ? recording : {};
  const recSteps = Array.isArray(recording) ? recording : (Array.isArray(rec.steps) ? rec.steps : []);
  if (!recSteps.length) throw new Error('Cannot replay: the recording has no steps');
  const steps = recSteps.map(s => {
    if (!s || typeof s !== 'object') return s;
    switch (s.do) {
      case 'open_app': return { do: 'open_app', app: s.app };
      case 'tap': return { do: 'tap', x: s.x, y: s.y };
      case 'tap_text':
        if (s.x !== undefined && s.y !== undefined && Number.isFinite(Number(s.x)) && Number.isFinite(Number(s.y))) {
          return { do: 'tap', x: Number(s.x), y: Number(s.y) };
        }
        return { do: 'tap_text', text: s.text };
      case 'type': return { do: 'type', text: s.text };
      case 'wait': return { do: 'wait', ms: s.ms };
      case 'expect_text': return { do: 'expect_text', text: s.text };
      case 'screenshot': return { do: 'screenshot', label: s.label };
      case 'back': return { do: 'back' };
      case 'home': return { do: 'home' };
      default: return { do: s.do };
    }
  });
  const wf = { appPackage: rec.appPackage || undefined, steps };
  if (options && typeof options.testData === 'object' && options.testData) wf.testData = options.testData;
  return runAccountTestWorkflow(provider, deviceId, wf, testDataStore || new TestDataStore(), { record: !!(options && options.record) });
}

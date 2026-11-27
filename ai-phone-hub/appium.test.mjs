// AppiumProvider tests: the provider against a local stub WebDriver HTTP
// server (node:http) implementing the W3C WebDriver + Appium endpoints the
// provider uses. This is NOT a live device cloud and proves nothing about
// any real service; it proves the provider speaks the documented protocol,
// parses real Appium page source, maps the hub's action set correctly,
// never leaks hub credentials into errors, and drives the account-test
// workflow engine — including its human handoff rule — over /source.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AppiumProvider, appiumConfigFromEnv, parseAppiumSource, redactAppiumUrl } from './appium-provider.mjs';
import { runAccountTestWorkflow, TestDataStore } from './workflows/account-test.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG_B64 = PNG.toString('base64');
// Built from parts on purpose: credential-shaped literals in test files
// have been mangled by tooling before (see fleet-agent.test.mjs).
const USER = ['cloud', 'user'].join('-');
const PASS = ['s3cr3t', 'pass', 'word'].join('-');

const PAGE_SIGNIN = `<hierarchy>
  <android.widget.FrameLayout bounds="[0,0][1080,2400]">
    <android.widget.TextView text="Welcome back" content-desc="" bounds="[40,100][600,180]" clickable="false" />
    <android.widget.EditText text="Email" content-desc="email field" bounds="[40,300][1040,420]" clickable="true" />
    <android.widget.EditText text="" content-desc="password field" bounds="[40,440][1040,560]" clickable="true" />
    <android.widget.Button text="Sign in" content-desc="sign in button" bounds="[40,600][1040,720]" clickable="true" />
  </android.widget.FrameLayout>
</hierarchy>`;
const PAGE_CAPTCHA = `<hierarchy>
  <android.widget.FrameLayout bounds="[0,0][1080,2400]">
    <android.widget.TextView text="Please complete the CAPTCHA to continue" content-desc="" bounds="[40,100][1000,220]" clickable="false" />
  </android.widget.FrameLayout>
</hierarchy>`;

function makeStubCloud() {
  const state = { sessions: new Map(), next: 1, calls: [], expectedAuth: 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64') };
  const send = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ value })); };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { /* keep null */ }
      state.calls.push({ method: req.method, url: req.url, body, auth: req.headers.authorization || null });
      const u = new URL(req.url, 'http://stub');
      const parts = u.pathname.split('/').filter(Boolean); // [wd, hub, ...]
      const rest = parts.slice(2);
      if (req.headers.authorization !== state.expectedAuth) {
        return send(res, 401, { error: 'unauthorized', message: 'bad cloud credentials' });
      }
      if (rest.length === 1 && rest[0] === 'status' && req.method === 'GET') return send(res, 200, { ready: true });
      if (rest.length === 1 && rest[0] === 'session' && req.method === 'POST') {
        const id = `sess-${state.next++}`;
        state.sessions.set(id, { caps: body?.capabilities?.alwaysMatch || {}, tappedSignIn: false, keys: [], actions: [], apps: [] });
        return send(res, 200, { sessionId: id, capabilities: { platformName: 'Android' } });
      }
      if (rest[0] === 'session' && rest[1]) {
        const id = rest[1];
        const sess = state.sessions.get(id);
        if (!sess) return send(res, 404, { error: 'invalid session id', message: 'session not found' });
        const tail = rest.slice(2).join('/');
        if (req.method === 'GET' && tail === '') return send(res, 200, { sessionId: id });
        if (req.method === 'DELETE' && tail === '') { state.sessions.delete(id); return send(res, 200, null); }
        if (req.method === 'GET' && tail === 'screenshot') return send(res, 200, PNG_B64);
        if (req.method === 'GET' && tail === 'source') return send(res, 200, sess.tappedSignIn ? PAGE_CAPTCHA : PAGE_SIGNIN);
        if (req.method === 'POST' && tail === 'actions') {
          sess.actions.push(body);
          const seq = body?.actions?.[0]?.actions || [];
          if (seq.some(x => x.type === 'pointerDown')) sess.tappedSignIn = true;
          return send(res, 200, null);
        }
        if (req.method === 'POST' && tail === 'keys') { sess.keys.push(body); return send(res, 200, null); }
        if (req.method === 'POST' && tail === 'back') return send(res, 200, null);
        if (req.method === 'POST' && tail === 'appium/device/activate_app') { sess.apps.push(body); return send(res, 200, null); }
        if (req.method === 'POST' && tail === 'appium/device/terminate_app') return send(res, 200, null);
        if (req.method === 'POST' && tail === 'appium/device/press_keycode') { sess.keycode = body?.keycode; return send(res, 200, null); }
        return send(res, 404, { error: 'unknown command', message: `no such endpoint: ${tail}` });
      }
      return send(res, 404, { error: 'unknown command', message: 'not found' });
    });
  });
  return { state, server };
}

async function makeProvider(extraCaps = {}) {
  const { state, server } = makeStubCloud();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const hubUrl = `http://${USER}:${PASS}@127.0.0.1:${port}/wd/hub`;
  const provider = new AppiumProvider({ hubUrl, caps: { platformName: 'Android', 'appium:deviceName': 'Stub Phone', ...extraCaps } });
  return { state, server, provider, hubUrl, port };
}
const close = server => new Promise(r => server.close(r));

/* ------------------------------- parsing -------------------------------- */
test('appium source parser: elements, bounds, clickable, text aggregate', () => {
  const s = parseAppiumSource(PAGE_SIGNIN);
  assert.match(s.text, /Welcome back/);
  assert.match(s.text, /Sign in/);
  const btn = s.elements.find(e => e.text === 'Sign in');
  assert.ok(btn, 'the Sign in button is an element');
  assert.deepEqual(btn.bounds, [40, 600, 1040, 720]);
  assert.equal(btn.clickable, true);
  assert.equal(btn.desc, 'sign in button');
  const email = s.elements.find(e => e.desc === 'email field');
  assert.deepEqual(email.bounds, [40, 300, 1040, 420]);
  const root = s.elements.find(e => e.bounds && e.bounds[0] === 0 && e.bounds[2] === 1080);
  assert.ok(root && root.text === '' && root.desc === '', 'the root container is parsed as a geometry-only element with no text — harmless for matching');
  const empty = parseAppiumSource('');
  assert.deepEqual(empty, { text: '', elements: [] });
  const ios = parseAppiumSource('<XCUIElementTypeButton name="Login" label="Login" x="20" y="300" width="200" height="50" enabled="true" />');
  assert.deepEqual(ios.elements[0].bounds, [20, 300, 220, 350], 'iOS x/y/width/height geometry is converted to bounds');
});

test('appium config: hub URL required, caps parsed, redaction hides credentials', () => {
  assert.throws(() => new AppiumProvider({}), /APPIUM_HUB_URL/);
  assert.throws(() => new AppiumProvider({ hubUrl: 'not a url' }), /not a valid URL/);
  assert.throws(() => appiumConfigFromEnv({ APPIUM_CAPS: '{nope' }), /APPIUM_CAPS is not valid JSON/);
  const cfg = appiumConfigFromEnv({ APPIUM_HUB_URL: 'https://hub.example/wd/hub', APPIUM_CAPS: '{"platformName":"Android"}', APPIUM_SESSION_TIMEOUT_MS: '5000' });
  assert.equal(cfg.caps.platformName, 'Android');
  assert.equal(cfg.sessionTimeoutMs, 5000);
  const redacted = redactAppiumUrl(`https://${USER}:${PASS}@hub.example:4443/wd/hub/`);
  assert.ok(!redacted.includes(PASS) && !redacted.includes(USER), 'redacted URL contains neither user nor password');
  assert.match(redacted, /\*\*\*:\*\*\*@hub\.example:4443\/wd\/hub/);
});

/* ------------------------------ lifecycle ------------------------------- */
test('appium: session lifecycle, screenshot bytes, status semantics, idempotent delete', async () => {
  const { state, server, provider } = await makeProvider();
  try {
    assert.equal(provider.simulated, false);
    assert.equal(provider.persistent, false, 'sessions are not persistent — flagged honestly');
    const { deviceId: id } = await provider.createDevice({});
    assert.match(id, /^appium:sess-1$/);
    const create = state.calls.find(c => c.method === 'POST' && c.url.endsWith('/session'));
    assert.equal(create.body.capabilities.alwaysMatch['appium:deviceName'], 'Stub Phone', 'configured caps are sent as W3C alwaysMatch');
    assert.equal(create.auth, state.expectedAuth, 'URL credentials are sent as Basic auth');

    assert.equal((await provider.getDeviceStatus(id)).state, 'running', 'a live session is running from creation');
    await provider.startDevice(id); // verifies alive; must not throw
    const shot = await provider.getScreenshot(id);
    assert.equal(shot.mime, 'image/png');
    assert.ok(Buffer.from(shot.data, 'base64').equals(PNG), 'screenshot bytes round-trip');

    await provider.stopDevice(id);
    assert.equal((await provider.getDeviceStatus(id)).state, 'stopped', 'stop parks the hub view');
    await assert.rejects(provider.executeAction(id, { type: 'press_home' }), /not running/i);
    await provider.startDevice(id);
    assert.equal((await provider.getDeviceStatus(id)).state, 'running');

    const h = await provider.healthCheck();
    assert.equal(h.ok, true);
    assert.ok(!h.detail.includes(PASS), 'health detail carries no credentials');

    await provider.deleteDevice(id);
    await assert.rejects(provider.getDeviceStatus(id), /not found/i, 'after delete the device is gone');
    await provider.deleteDevice(id); // idempotent
    assert.equal(state.sessions.size, 0, 'the cloud session was ended');
  } finally { await close(server); }
});

test('appium: an expired cloud session reports stopped/offline, and start refuses honestly', async () => {
  const { state, server, provider } = await makeProvider();
  try {
    const { deviceId: id } = await provider.createDevice({});
    state.sessions.delete('sess-1'); // the cloud ended it (timeout, billing, …)
    const st = await provider.getDeviceStatus(id);
    assert.equal(st.state, 'stopped');
    assert.match(st.detail, /offline/);
    await assert.rejects(provider.startDevice(id), /no longer alive/);
  } finally { await close(server); }
});

/* ------------------------------- actions -------------------------------- */
test('appium: action mapping — open_app, tap payload shape, swipe, type_text, back, home', async () => {
  const { state, server, provider } = await makeProvider();
  try {
    const { deviceId: id } = await provider.createDevice({});
    await provider.executeAction(id, { type: 'open_app', app: 'com.example.app' });
    assert.equal((await provider.getDeviceStatus(id)).foreground, 'com.example.app');
    const sess = state.sessions.get('sess-1');
    assert.equal(sess.apps[0].appId, 'com.example.app');

    // findUiElement reads the sign-in page — do it before any tap, because
    // the stub flips to the CAPTCHA page after the first pointer tap.
    const found = await provider.findUiElement(id, 'Sign in');
    assert.equal(found.found, true);
    assert.deepEqual(found.center, { x: 540, y: 660 });
    assert.equal((await provider.findUiElement(id, 'No such label')).found, false);

    await provider.executeAction(id, { type: 'tap', x: 100, y: 200 });
    const tapSeq = sess.actions.at(-1).actions[0];
    assert.equal(tapSeq.type, 'pointer');
    assert.equal(tapSeq.parameters.pointerType, 'touch');
    assert.deepEqual(tapSeq.actions[0], { type: 'pointerMove', duration: 0, x: 100, y: 200 });
    assert.ok(tapSeq.actions.some(x => x.type === 'pointerDown') && tapSeq.actions.some(x => x.type === 'pointerUp'), 'tap is a full W3C pointer sequence');

    await provider.executeAction(id, { type: 'swipe', x1: 100, y1: 800, x2: 100, y2: 200 });
    const swipeSeq = sess.actions.at(-1).actions[0].actions;
    assert.deepEqual(swipeSeq[2], { type: 'pointerMove', duration: 250, x: 100, y: 200 });

    await provider.executeAction(id, { type: 'type_text', text: 'hello' });
    assert.deepEqual(sess.keys.at(-1), { value: ['h', 'e', 'l', 'l', 'o'] }, 'type_text uses the sendKeys endpoint with a char array');

    await provider.executeAction(id, { type: 'press_back' });
    assert.ok(state.calls.some(c => c.url.endsWith('/back')));
    await provider.executeAction(id, { type: 'press_home' });
    assert.equal(sess.keycode, 3, 'press_home sends the Android HOME keycode');
    assert.equal((await provider.getDeviceStatus(id)).foreground, 'launcher');
  } finally { await close(server); }
});

test('appium: honest app operations and capabilities', async () => {
  const { server, provider } = await makeProvider();
  try {
    const { deviceId: id } = await provider.createDevice({});
    await assert.rejects(provider.installApplication(id, 'maps'), /APPIUM_CAPS "app".*BEFORE session creation/);
    await assert.rejects(provider.uninstallApplication(id, 'maps'), /fixed by APPIUM_CAPS/);
    await assert.rejects(provider.listApplications(id), /no standard endpoint/);
    await assert.rejects(provider.resetDevice(id), /no factory-reset API/);
    const c = provider.capabilities();
    assert.deepEqual(
      { screenshots: c.screenshots, readScreen: c.readScreen, findUiElement: c.findUiElement, install: c.install, accounts: c.accounts, factoryReset: c.factoryReset, destroysDevice: c.destroysDevice },
      { screenshots: true, readScreen: true, findUiElement: true, install: false, accounts: false, factoryReset: false, destroysDevice: true },
    );
  } finally { await close(server); }
});

test('appium: credential redaction — an auth failure error contains no password and no raw URL', async () => {
  const { server, port } = await makeProvider();
  try {
    const wrongPass = ['wrong', 'password'].join('-');
    const bad = new AppiumProvider({ hubUrl: `http://${USER}:${wrongPass}@127.0.0.1:${port}/wd/hub`, caps: {} });
    const err = await bad.createDevice({}).then(() => null, e => e);
    assert.ok(err, 'create with wrong credentials fails');
    assert.match(err.message, /HTTP 401/);
    assert.ok(!err.message.includes(wrongPass), 'the error must not contain the password');
    assert.ok(!err.message.includes(`${USER}:`), 'the error must not contain the userinfo');
    assert.match(err.message, /\*\*\*:\*\*\*@127\.0\.0\.1/, 'the error names the hub in redacted form');
    const h = await bad.healthCheck();
    assert.equal(h.ok, false, 'healthCheck reports the failure without throwing');
    assert.ok(!h.detail.includes(wrongPass));
  } finally { await close(server); }
});

/* --------------------- account-test engine integration ------------------- */
test('appium + account-test engine: workflow runs over /source and hands off on the CAPTCHA screen', async () => {
  const { server, provider } = await makeProvider();
  try {
    const { deviceId: id } = await provider.createDevice({});
    const store = new TestDataStore();
    const result = await runAccountTestWorkflow(provider, id, {
      appPackage: 'com.example.app',
      steps: [
        { do: 'open_app' },
        { do: 'tap_text', text: 'Sign in' },   // resolves from page 1, taps → stub flips to the CAPTCHA page
        { do: 'expect_text', text: 'Welcome' }, // reads page 2 → CAPTCHA marker → handoff, nothing solved
        { do: 'type', text: '{{email}}' },      // must never execute
      ],
    }, store);
    assert.equal(result.status, 'human_handoff_required');
    assert.equal(result.marker, 'captcha');
    assert.equal(result.steps.length, 3, 'the workflow stopped at the verification screen');
    assert.equal(result.steps[1].ok, true, 'tap_text resolved the Sign in element from the parsed source');
    assert.match(result.steps[1].detail, /tapped "Sign in" at 540,660/);
  } finally { await close(server); }
});

# Writing an Android provider for AI Phone Hub

The app talks to Android ONLY through `VirtualDeviceManager` → `AndroidProvider` (`provider.mjs`).
Nothing else in the codebase (scheduler, agent loop, chat, UI, API) knows provider internals.
`MockAndroidProvider` is the development provider (`name:'mock'`, labelled **SIMULATED — DEVELOPMENT PROVIDER**). A real provider is a new class + one registration line — no application code changes.

```js
import {AndroidProvider,AndroidProviderFactory} from './provider.mjs';
class MyProvider extends AndroidProvider{ name='myprovider'; simulated=false; persistent=true; label='MY PROVIDER' /* …methods… */ }
AndroidProviderFactory.register('myprovider',cfg=>new MyProvider(cfg));
// start the server with the provider selected via new Hub({provider:'myprovider'}) (one provider per deployment)
```

## Required methods (all async; throw `Error` on any failure — never return "ok" you have not confirmed)
| Method | Contract |
|---|---|
| `createDevice(opts)` | Provision a device; return `{deviceId}`. Must NOT return until the provider confirms it exists. The app shows "Ready" only after this resolves. |
| `startDevice(id)` | Boot/resume. The app then calls `getDeviceStatus` and fails unless `state==='running'`. |
| `stopDevice(id)` | Shut down; idempotent. |
| `restartDevice(id)` | Stop then start (base-class default provided; override if the provider has a native restart). |
| `deleteDevice(id)` | Destroy device and its storage. Must be safe if the device is already gone. |
| `getDeviceStatus(id)` | `{state:'running'\|'stopped'\|'unknown', foreground:string\|null}`. This is the app's **only source of truth** for verification; it must reflect real state (e.g. the actually-foregrounded app), not the last command sent. |
| `getScreenshot(id)` | `{mime, data(base64)}`; simulators may return `{description}` instead. Throw if the device is not running. |
| `executeAction(id, action)` | Perform one **already-validated** action (`open_app, close_app, tap, type_text, press_back, press_home, screenshot, read_screen, wait`). Resolve only when done; throw on failure. Never evaluate AI text; implement the fixed set only. |
| `listApplications(id)` | Lower-case package/app names currently installed. |
| `installApplication(id, app)` / `uninstallApplication(id, app)` | The app verifies success by re-listing; a no-op that returns normally is reported as a failure. |
| `resetDevice(id)` | Return to factory baseline and leave the device **stopped** with baseline apps. |

## Optional integrations
- `attachAccount(id, accountRef)` / `attachNetwork(id, networkRef)`: default throws "not supported". Declare support in `capabilities()` → `{screenshots, accounts, networks}`; the Settings page shows these. Pass **provider-side references**, never raw passwords/tokens/proxy credentials; do not implement 2FA/CAPTCHA/device-verification bypass or ban evasion.

## Flags
`name` (unique, stored on phone rows) · `simulated` (true ⇒ UI shows the provider label and results say "SIMULATOR") · `persistent` (true ⇒ devices survive an app restart; queued work is then re-queued instead of failed) · `label`.

## Verify your provider
```js
// my-provider.contract.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import {providerContract} from './provider.mjs'; import {MyProvider} from './my-provider.mjs';
await providerContract(()=>new MyProvider(cfg),{test,assert});
```
The contract checks lifecycle, observable state after actions, install/uninstall/reset semantics, screenshot rules, capability honesty, and device isolation. It is also run against an independently written `TinyProvider` in `hub.test.mjs`, plus a full Hub flow on it, which is the proof that the app does not depend on Mock internals.

## Not covered by the contract (you must test live)
Real boot times and timeouts, flaky networks, concurrent-device limits of your platform, screenshot sizes, and anything involving real accounts or networks.

## Concurrency, timeouts and crash semantics (read before writing a real provider)
- **Calls may arrive concurrently, for different devices, from several processes.** The scheduler guarantees a phone never has two *task* actions in flight at once, but other operations (screenshot, app list/install, status checks, reconciliation) can overlap with a task on the same device. Make your provider safe for that, or serialise per device internally.
- **Deadlines.** The app bounds every `executeAction`/status call with the task deadline (default 60 s) and fails the target if it does not return. The call may still complete on your side afterwards; give your provider its own, shorter timeouts and make late completions harmless.
- **Crash semantics.** If a worker dies mid-action, the app marks that target *failed* and **never re-runs it automatically**; the device may or may not have performed the action. Keep `executeAction` as idempotent as you can and report accurate state through `getDeviceStatus`.
- **`getDeviceStatus` is the source of truth.** `hub.reconcile()` (hourly and on demand) corrects stored phone status from it, and marks a device that no longer exists as `failed`. After `deleteDevice(id)`, `getDeviceStatus(id)` must throw (that is how deletion is verified).
- **`deleteDevice` must be idempotent.** If it fails, the app keeps the device reference and retries later (`purgeDeletedDevices`, hourly).
- **`persistent`.** Return `true` only if devices survive a restart of the app. If `false`, all phones are marked stopped on startup (their devices are assumed gone).
- **Fencing.** The app fences its own database writes with per-claim tokens, but cannot fence your device: if you can reject stale commands (e.g. a request id), do.
- **Reference providers in this repo:** `MockAndroidProvider` (in-memory), `test-support/shared-provider.mjs` (file-backed, usable from several processes; includes an execution log for verifying concurrency) and `test-support/label-fixture.mjs` (UI labelling only). All three, plus any new provider, must pass `providerContract`.


## Built-in real provider: `PROVIDER=adb` (UNTESTED ON A REAL DEVICE)
`adb-provider.mjs` drives emulators and USB/network devices through the standard `adb` tool. It passes the provider contract **against a fake adb only**.
- A device is an adb serial that is already attached; `createDevice` allocates a free one (`ADB_SERIALS` limits the pool). It does not create emulators or phones.
- `running` = screen awake, `stopped` = screen asleep, `unknown` = device offline/unauthorised (reported, not treated as deleted). `deleteDevice` releases the serial and never wipes it. `resetDevice` uninstalls third-party apps and goes home (not a factory reset).
- Apps are package ids or aliases (`chrome youtube telegram whatsapp settings gmail maps` + `ADB_ALIASES`). Install needs `ADB_APK_DIR/<alias>.apk`.
- Safety: every adb argument is built from validated fields; typed text is single-quoted for the device shell and limited to printable ASCII; the AI never supplies a command string.
- Accounts and networks are not supported (`capabilities().accounts/networks = false`); they refuse honestly.
- Optional contract methods added: `getDeviceInfo`, `readScreen`, `findUiElement`, `healthCheck`; optional action `swipe` (`{x1,y1,x2,y2}`); `capabilities()` declares `swipe/readScreen/findUiElement/deviceInfo`. `executeAction(id, action, ctx)` receives `ctx={userId,phoneId,taskId}`; `createDevice({userId,phoneId,inUse})` receives the serials already assigned. Foreground values must be normalised (`launcher`, or the app name you were given); `appIs()` is the safety net for package ids.
- First live run checklist: `adb devices` shows `device`; run `GET /provider/health`; start a phone; try `open Chrome`, a screenshot and a swipe; compare `dumpsys window` focus parsing on your Android version.

## Built-in real provider: `PROVIDER=emulator` (NEVER RUN ON REAL HARDWARE)
`emulator-provider.mjs` (extends `AdbProvider`, so screenshots, actions, screen reading and app handling are shared) creates and manages genuine Android Emulator AVDs. Full setup, semantics and first-run assumptions: **EMULATOR_SETUP.md**. Check a host with `npm run emulator:doctor`; prove it with `npm run test:real-emulator`.
- **Lifecycle contract extension.** `getDeviceStatus` may return `state` = `running` | `stopped` | `unknown` (as before) or `creating` | `starting` | `failed`, plus an optional `detail` string (shown to the user as the reason). Only `running` means Android is booted and connected. `capabilities().asyncLifecycle=true` tells the Hub to run create/start/stop/reset as background jobs and show `creating/starting/stopping` instead of blocking the request. `startDevice` must be idempotent and resumable (a Hub restart may call it for a boot already in progress), and `stopDevice`/`deleteDevice` must cancel a start in flight.
- **Optional `listDevices()`** returns `[{id,created}]` so the Hub can report (and, with `HUB_PURGE_ORPHAN_DEVICES=1`, destroy) devices no phone references.
- **Device id = AVD name** (stable, derived from the phone id); the adb serial is discovered and verified on every call through the `knows()/adbSerial()` hooks of `AdbProvider`.
- **Tests.** The provider contract passes against it only through the **fake toolchain** (`test-support/fake-emulator-host.mjs`). `emulator.real.test.mjs` contains the real-device tests and is skipped on hosts that cannot run an emulator.

### Redroid provider (experimental)

The Redroid adapter supports ADB screenshots, UI hierarchy dump/read, package listing, APK install from an HTTPS URL (download/push/install), uninstall, and Wi-Fi enable/disable/status shell actions when the Android image permits them. These are provider-level functions and require a compatible privileged Redroid host, private Docker API, ADB and Android image. They have not been live-tested in this workspace. Do not expose Docker or ADB publicly.


Redroid provider note: screen hierarchy reading is exposed through `readScreen`; Wi-Fi toggle/status are provider actions but depend on Android build permissions. `findUiElement` is not currently implemented by Redroid and its capability is therefore declared false. APK URL installation is reachable through the authenticated phones/apps API with op=install and app set to a direct HTTPS APK URL. It requires a configured real Redroid host; the API verifies that a new package appears after install. Automatic APK-source discovery is not yet implemented. The Hub routes app inventory, install, and uninstall requests through a provider-gated app operation method. The Hub routes app inventory, install, and uninstall requests through a provider-gated app operation method.

Chat syntax added for real Redroid providers: `wifi on phone N`, `wifi off phone N`, `wifi status phone N`, and `install APK https://... on phone N`. The APK URL is checked for private/local DNS addresses, redirect responses are refused, and download size is capped. As with any DNS-based URL validation, host-side network egress restrictions are recommended as the final protection against DNS rebinding or unusual resolver behavior.


## Built-in real providers: `PROVIDER=remote-adb` and `PROVIDER=vsphone` (remote cloud Android)

Added 2026-11-26 for hosts that cannot run Android locally (no KVM, no Docker, no binderfs): the Android device lives on a provider's infrastructure and the Hub only talks to it over the network.

### `remote-adb` — any cloud Android that ends in an `adb connect` endpoint
`remote-adb-provider.mjs` extends `AdbProvider`, so screenshots, UI reading (`readScreen`/`findUiElement`), control, app operations and task execution are the full ADB behaviour. It adds endpoint lifecycle only: `createDevice` runs `adb connect` on the next free entry of `REMOTE_ADB_ENDPOINTS` (comma-separated `host:port`) and allocates it; `startDevice` reconnects first if the connection dropped; `deleteDevice` releases the allocation and disconnects (the remote phone is never wiped by delete; `resetDevice` keeps the ADB semantics — uninstall third-party apps, go home). `ADB_BIN`, `ADB_APK_DIR`, `ADB_ALIASES`, `ADB_TIMEOUT_MS` are shared with the `adb` provider; `REMOTE_ADB_CONNECT_TIMEOUT_MS` defaults to 20000. Passes the shared provider contract against the fake adb (extended with `connect`/`disconnect`) in `remote-adb.test.mjs`. **Not yet run against a live cloud endpoint.**

Which services produce a suitable endpoint:
- **Genymotion SaaS** — `pip3 install gmsaas`, `gmsaas auth token <API_TOKEN>`, start an instance, `gmsaas instances adbconnect <uuid>` prints a `localhost:<port>` endpoint. Instances are NOT persistent across stop (save a custom recipe to restore state, or leave the instance running — pay-as-you-go is per minute). Trial: 60 free minutes on request (Individual).
- **Samsung Remote Test Lab** — free real devices (20 credits/day ≈ 5 h). Reserve in the web UI, run Samsung's `rdb` bridge binary on this host, use the localhost endpoint it exposes. No API and not persistent: a human starts each session, so this suits supervised testing, not an unattended fleet.
- **Sauce Labs private (dedicated) devices** — their Real Device Access bridge exposes `adb connect localhost:7001`. Enterprise/private devices only; public devices expose no ADB endpoint.
- **VSPhone / VMOS cloud phones** — their API/console returns an SSH tunnel command (`ssh ... -L <local>:adb-proxy:<remote> -Nf`) plus `adb connect localhost:<port>`; run the tunnel on this host and list the localhost endpoint here, or use the native `vsphone` provider below.
- **Your own Android/Redroid on a rented KVM VPS** — Redroid needs the `binder_linux` kernel module in the guest (KVM only; impossible on OpenVZ/LXC). Forward the adb port over SSH (`ssh -L 5555:127.0.0.1:5555 vps`) and use `localhost:5555`. Never expose port 5555 publicly.

### `vsphone` — VSPhone cloud phones via their native REST API
`vsphone-provider.mjs` implements the provider contract over the VSPhone Server OpenAPI (`VSPHONE_API_BASE`, default `https://api.vsphone.com`; the same padApi family is published by VMOS Cloud). Requests are signed with the documented HMAC-SHA256 scheme (`vsphoneSign`, transcribed from the official User Guide's reference implementation). Config: `VSPHONE_ACCESS_KEY` + `VSPHONE_SECRET_KEY` (VSPhone console → Developer → API), optional `VSPHONE_PAD_CODES` (comma-separated; empty = allocate any phone on the account), `VSPHONE_APK_DIR` for installs, `VSPHONE_SCREEN_W/H` for touch coordinates (default 1080x2400).
- A device is a phone **already rented** in the VSPhone console: `createDevice` allocates one and never buys anything (`createMoneyOrder` is a purchase and is deliberately not called); `deleteDevice` only releases the allocation — the rented phone, its data and its billing are untouched.
- Cloud phones are always on and there is no power API: `startDevice` waits for normal status (cvmStatus 100); `stopDevice` ends the Hub's session (dissolveRoom + local stopped state, the same mapping `adb` uses for screen-off on hardware it cannot power down). `restartDevice` and `resetDevice` use the real endpoints — **reset wipes the phone**.
- Screenshots: `getLongGenerateUrl` image URL, fetched server-side. Actions map to `startApp`/`stopApp`, `simulateTouch` (tap/swipe), `inputText`, and `asyncCmd` keyevents. Apps: `listInstalledApp`; install = `uploadFile` → `uploadFileV3(autoInstall)` from `VSPHONE_APK_DIR`; uninstall = `uninstallApp`.
- Honest gaps: `readScreen`/`findUiElement` are **not** offered (the REST API has no UI-hierarchy call; capabilities declare them false). For full UI reading on a VSPhone phone, use its ADB tunnel with `PROVIDER=remote-adb` instead.
- Status: implemented from the official OpenAPI documentation (2026-11-26) and tested against a stub fetch implementing the documented endpoints (`vsphone.test.mjs`) — **not yet run against a live VSPhone account**; response parsing is defensive and the first live run may need tuning. VSPhone does not publish an official public price list; confirm the plan price and API access in the console before relying on either.

## Built-in real provider: `PROVIDER=oracle` (Redroid on your own Oracle Cloud host)

`oci-provider.mjs` runs real Android on ONE Oracle Cloud instance you own (target: the Always Free Ampere A1 — as of the June 2026 free-tier update that is **2 OCPU / 12 GB RAM total**, 200 GB block storage, home region only) and drives it entirely over SSH tunnels, so nothing Android-related is exposed publicly:

- **Host power (optional):** with OCI API credentials configured, the provider signs OCI REST requests (Signature v1, RSA-SHA256 — `ociSign`, cryptographically test-verified) to read the instance state and START/STOP/RESET it; `createDevice` auto-starts a stopped instance and waits for SSH. It manages that one existing instance only — it never creates cloud resources, so it cannot create anything paid.
- **Connectivity:** an SSH tunnel to the host's loopback Docker API (127.0.0.1:2375) plus one tunnel per device ADB port, opened on demand through the Redroid provider's `onAdbTarget` hook and dropped on delete. Device lifecycle, screenshots, screen reading, UI control and app operations are delegated to `RedroidProvider` (image `redroid/redroid:13.0.0_64only-latest` — the 64-bit-only build, because A1 server kernels may lack 32-bit compat — with `androidboot.use_memfd=true`, because kernels ≥ 5.18 have no ashmem).
- **Resource manager:** before every create, the provider reads the host's real RAM/CPU/disk over SSH and refuses to over-allocate (`OCI_PER_DEVICE_RAM_MB` default 3072, `OCI_RESERVE_RAM_MB` default 2048, `OCI_PER_DEVICE_DISK_MB` default 10240, `OCI_MAX_DEVICES` default 4). On a 2 OCPU/12 GB free host the honest capacity is **2 active devices** (3 light) — the provider reports the computed number from the host itself, in `healthCheck`.
- **Host preparation:** run `deploy/oracle/setup-android-host.sh` on the instance once (installs Docker, loads `binder_linux` — installing `linux-modules-extra` if needed — sets the loopback Docker listener, pulls the image, and smoke-tests a real Redroid boot). Keep the OCI security list at SSH-only from your hub's IP.
- **Config:** `OCI_SSH_HOST`, `OCI_SSH_USER` (default ubuntu), `OCI_SSH_KEY_FILE`, `OCI_SSH_PORT`; optional API: `OCI_TENANCY_OCID`, `OCI_USER_OCID`, `OCI_FINGERPRINT`, `OCI_KEY_FILE`, `OCI_REGION`, `OCI_INSTANCE_OCID`.
- **Status:** implemented 2026-11-26 and tested against a stub OCI API (signature verified with the public key), a fake SSH host and a fake Docker/adb host running the real Redroid code path (`oci.test.mjs`). **Not yet run against a live Oracle account** — signup (card validation, SMS, home-region choice) is account-holder-only. Note: Oracle may reclaim *idle* Always Free instances (7-day p95 CPU/network/memory all under 20%), so keep the host doing its job or expect to recreate it; device data lives on the instance's block volume.

## Built-in real provider: `PROVIDER=fleet` (distributed multi-node fleet)

`fleet-provider.mjs` + `fleet-nodes.mjs` turn the hub into a multi-node fleet: many execution nodes the operator legitimately controls, one hub, one device inventory. Full documentation: **FLEET.md**.

- **Nodes** are persisted in a `NodeRegistry` (JSON file, `FLEET_NODES_FILE`, default `./data/fleet-nodes.json`, atomic writes): id, label, kind (`redroid` → a Redroid host's Docker API, normally an SSH-tunnel loopback URL; `remote-adb` → an `adb connect` endpoint), optional `maxDevices` slot cap, per-device resource assumptions, enabled flag, health/heartbeat. The same store holds the device→node allocation map used for capacity accounting and routing. No hardcoded fleet-size limit — capacity is the sum of node slots, computed from live allocations.
- **Routing**: the provider owns one backend instance per node (`RedroidProvider` / `RemoteAdbProvider`, built lazily) and routes every operation by the device id's `fleet:<nodeId>:<backendId>` namespace, cross-checked against the allocation map. Allocation picks the enabled, healthy node with the most free slots (deterministic tie-break); with no room anywhere, `createDevice` throws a capacity error naming the real totals — it never invents a device.
- **Runtime management**: nodes can be registered/updated without a restart via the provider's `registerNode` (exposed as the MCP tool `fleet_register_node`, alongside `fleet_nodes` and `fleet_capacity`). Hosts are prepared with `deploy/fleet/setup-android-node.sh` (binder, Docker loopback listener, image pull, real boot smoke test, printed tunnel + registration instructions).
- **Security**: Docker 2375 and ADB 5555 stay on node loopback and are reached only through SSH tunnels; node records hold no credentials.
- **Status**: implemented 2026-11-27, tested in `fleet.test.mjs` against per-node fake Docker/adb hosts running the real Redroid/ADB code paths (lifecycle, two-node allocation + routing, capacity refusal, runtime registration, health aggregation). **Not yet run against live fleet nodes** — none are registered yet. Honest scale: fleet capacity = Σ node slots; at ~3 GB RAM per Android 13 device a 12 GB node honestly runs 2–3 devices, so thousands of *simultaneous* devices require thousands of GB of real node RAM across the fleet.

## Built-in real provider: `PROVIDER=appium` (session-based real devices at Appium device clouds)

`appium-provider.mjs` drives REAL devices at Appium/WebDriver device clouds (BrowserStack App Automate, Sauce Labs Real Device Cloud, LambdaTest, and compatible services) over the standard W3C WebDriver protocol plus Appium extension endpoints. Its purpose in this project is the **account-testing engine** (`workflows/account-test.mjs`): those clouds run open-source programmes that grant free device minutes to open-source projects, and this provider is how the hub would spend them — see `SPONSORSHIP.md` at the project root for the (unsubmitted) draft applications.

- **A device is a cloud session, and sessions end.** `createDevice` opens a session with `APPIUM_CAPS` as W3C `alwaysMatch` capabilities and returns `appium:<sessionId>`; `deleteDevice` ends the session (idempotent). `persistent=false` and the label says "session-based, not persistent": when a session ends or expires, the device and its data are gone, and `getDeviceStatus` reports it stopped with an "offline" detail. There is no power API — a session is running from creation; `stopDevice` only parks the hub's view locally (the cloud session, and its billing, continues), and `startDevice` un-parks it after verifying the session is still alive.
- **Config:** `APPIUM_HUB_URL` (the cloud's hub URL; it may embed `user:password` — credentials are sent only as an `Authorization` header, the request URL is rebuilt without userinfo, and no error message or log line ever contains the URL or the credentials; errors name the hub in redacted form), `APPIUM_CAPS` (JSON object, e.g. `{"platformName":"Android","appium:deviceName":"…","appium:app":"…"}`), optional `APPIUM_SESSION_TIMEOUT_MS` (request timeout, default 120000).
- **Actions:** `open_app`/`close_app` → `activate_app`/`terminate_app`; `tap`/`swipe` → W3C pointer action sequences; `type_text` → the sendKeys endpoint (`/session/:id/keys`); `press_back` → `/back`; `press_home` → `press_keycode` 3 (Android). Where a cloud disables an extension endpoint, the action throws a clear "not supported by this Appium endpoint" error — it never fakes success.
- **Screen reading IS offered** (`readScreen: true`, `findUiElement: true`): `GET /session/:id/source` returns the UI hierarchy as XML, parsed by a small dependency-free parser into `{text, elements:[{text, desc, bounds, clickable}]}` (Android `bounds="[x1,y1][x2,y2]"` and iOS x/y/width/height are both handled). Screenshots come from `/session/:id/screenshot`.
- **Honest gaps:** apps are installed only by setting `app` in `APPIUM_CAPS` before session creation — `installApplication`/`uninstallApplication`/`listApplications`/`resetDevice` throw clear errors explaining that, and `capabilities()` declares `install:false, factoryReset:false, accounts:false, networks:false, deviceInfo:false, destroysDevice:true`.
- **Status:** implemented 2026-11-27 from the W3C WebDriver + Appium protocol documentation and tested against a local stub WebDriver server (`appium.test.mjs`: lifecycle, screenshot bytes, source parsing, action payload shapes, credential redaction, and the account-test engine handing off on a CAPTCHA screen). **Not yet run against a live device cloud** — no account credentials were available; cloud-specific capability names and endpoint availability may need tuning on first use.

### Evaluated and rejected: MyAndroid.org (OffiDocs) — no integrable interface (checked live 2026-11-26)

MyAndroid.org is a genuinely free, no-account browser product: a real Android Emulator session streamed remote-desktop-style inside an iframe (window title "Android Emulator - tablet:5501", run by OffiDocs Group OU). It was investigated live on 2026-11-26 and **cannot be a provider**, for reasons stated on its own pages: (1) sessions are destroyed after **5 minutes of inactivity** and everything is erased when the browser closes — no persistence, no reconnect, no session identifier a backend could reuse; (2) there is **no API, no developer page, no API keys, and no ADB** anywhere in the product — the only control surface is a human's mouse and keyboard in the browser; (3) one emulator per browser session, ad-supported — nothing that legitimately supports a fleet. Driving it from the hub would require scraping an ad-supported consumer website's session pages, which is exactly the fragile, rule-breaking pattern this project does not use. Verdict: fine for a human to try an app for a few minutes; not a cloud Android backend. The closest genuinely free, no-card real-device route remains Samsung Remote Test Lab via `remote-adb` above (human starts each session); the closest fully automated permanent-free route is the `oracle` provider below (its signup does require a card for validation, though the tier itself is free).

### Text-targeted UI interaction

The Redroid provider reads a UIAutomator hierarchy, selects a clickable element whose visible text or content description matches the query (case-insensitive substring), and taps the center of its bounds. `tap_text` is a validated action and reports an error if no match or usable bounds exist.

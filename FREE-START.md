# Virtual Mobile AI — free setup

**No paid AI API key is required.** Built-in rule-based commands are available in free mode. The mock provider is a simulator; real virtual phones require a compatible Android Emulator/Redroid host or connected ADB devices.

## Start the Hub/chat UI

1. Install Node.js 22 or newer.
2. In the project root, copy `.env.example` to `.env` and configure the provider. `PROVIDER=mock` is for demos only; the included example defaults to Redroid.
3. Install dependencies with `npm install`.
4. Start with `npm start`.
5. Open `http://localhost:3000`, register, and use the chat.

Free mode (`FREE_MODE=1`) avoids paid AI API calls. Optional Ollama reasoning is local and requires installing Ollama and a model yourself.

## Large fleets / software ceiling

The free configuration sets `MAX_DEVICES=1000` as a configurable software ceiling and `MAX_CONCURRENT_TASKS=3`. These are configuration defaults—not a promise of 1,000 running Android instances. Adjust after host testing. A phone can be stopped to release host resources; whether it can be resumed with its data preserved depends on provider persistence.

## Chat commands

- List/count phones and provider status.
- Create phones; start, stop, restart, reset or delete according to provider support.
- Open apps, type, tap, swipe, back/home, wait, read screen and screenshot.
- Run scheduled tasks against one phone or selected/group phones.
- Groups support bulk lifecycle operations and per-phone results.

Built-in commands are rule-matched, not an unrestricted general-purpose AI. Optional local-model reasoning is available only when configured. Unsupported requests should be reported as unsupported rather than falsely completed.

## Providers

- **Mock:** simulator for development/testing, not Android.
- **ADB:** connected Android devices or ADB endpoints configured on your host.
- **Android Emulator:** requires Android SDK/system image and host virtualization support; see `ai-phone-hub/EMULATOR_SETUP.md`.
- **Redroid:** containerized Android; see the included runner and `self-host` docs. Requires a suitably configured Linux host, kernel and container permissions.

## Verification

Run `cd ai-phone-hub && npm test`. `npm run emulator:doctor` checks host prerequisites. `npm run test:real-emulator` requires a configured host. Mock/fake test success is not live Android validation. No guaranteed free unlimited cloud host is bundled.


## Fleet size configuration

The free-mode configuration sets `MAX_DEVICES=1000` as a software inventory ceiling. It is not a claim that 1,000 Android systems can boot simultaneously. Choose a provider that actually supports provisioning; for Redroid, use a compatible Linux host with container privileges and keep Docker/ADB endpoints private. The mock provider is for tests and demonstrations, not live Android.

## What to test on the host

1. Run `npm install` to install project dependencies.
2. Run `npm test` for the project's core automated tests.
3. Run `npm run lint` and `npm run build` to verify TypeScript and frontend build.
4. Configure a real provider on a compatible host and run the provider-specific setup/doctor and live tests. Passing mock tests alone does not establish that live Android boots.

## Redroid provider improvements in this build

The Redroid provider exposes Android UI-hierarchy reading through its screen-read interface and Wi-Fi toggle/status actions where ADB permissions and the Android build support them. UI-element lookup is not currently declared as supported. The provider implementation includes HTTPS APK download/install using ADB push and `pm install`, with download size and URL restrictions. On a running Redroid phone, the authenticated `phones/apps` endpoint can request `op=install` with a direct APK URL; it verifies a newly installed package appears. These operations require a real configured Redroid host and have not been live-tested in this environment. Do not expose Docker Engine or ADB ports publicly; keep them on a private/loopback network and configure Docker authentication/TLS.

These provider functions do not, by themselves, make the chat natural-language AI autonomous. The command parser, configured AI planner, task execution/verification and server endpoints must be connected to invoke them. A real model/provider and real Android host are still needed for end-to-end operation.

## Newly exposed chat commands

In the AI Phone Hub chat interface (with a running, configured Redroid phone), use:
- `wifi on phone 1`, `wifi off phone 1`, or `wifi status phone 1` — ADB-backed actions, subject to Android image permissions.
- `install APK https://public-host/path/app.apk on phone 1` — install a direct APK URL; the provider checks the URL's DNS/IP addresses for private/local destinations, rejects redirects, limits downloads to 200 MB and checks package installation at the Hub layer.

These commands are implemented in the chat UI/API but remain provider-dependent and require a real Redroid host to test end-to-end. Google Play Store automation is not included; F-Droid repository package discovery and verified installation are supported through the Hub endpoints and autonomous action planner.


### Text-targeted taps

For providers that support UI hierarchy reading (including Redroid), use `tap text <visible label> on phone <number>` to select a matching clickable screen element and tap its center. It fails if no clickable match is found rather than guessing coordinates.

### Chat app controls
In the chat, use `list apps on phone 1`, `launch <package> on phone 1`, `uninstall <package> on phone 1`, or `install APK <direct-HTTPS-url> on phone 1`. App installation from URLs is Redroid-only and requires a public direct APK URL. For button-based control, `tap text <visible label> on phone 1` reads the hierarchy and taps a matching clickable element.

## New standalone deployment / autonomous agent features

See `DEPLOY-ALL.md` for the full deployment path. The chat supports F-Droid repository searching (`find app <query>`), verified package installs (`install fdroid <package> on phone <n>`), and the optional local Ollama task agent. Redroid provisioning uses the asynchronous lifecycle so phone creation doesn't hold the chat request open while Android boots.


### One-command Redroid installation

On a dedicated compatible Linux host, run `sudo bash deploy/complete-install.sh`. To install the optional local Ollama agent/model as well, run `sudo bash deploy/complete-install.sh --local-ai`. The installer requires Docker privileges, a binder-capable kernel, and sufficient host resources.

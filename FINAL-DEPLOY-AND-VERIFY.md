# Deploy and verify the Virtual Mobile Chat Agent

This repository contains the hub, web frontend and Redroid provider. A working Redroid deployment needs a compatible Linux host with Docker, ADB and Binder/binderfs; it is not a phone emulator that runs inside the APK/browser itself.

## 1. Prepare a Linux host

- Use a supported Linux server (Ubuntu/Debian recommended), with Node.js 22+, Docker Engine and ADB.
- Confirm the host kernel exposes Binder/binderfs and that Docker is usable by the account deploying the hub.
- Do not expose the Docker API or ADB port to the public Internet. The Redroid provider intentionally binds mapped ADB ports to loopback.

## 2. Install and configure

From the project root:

```bash
bash deploy/complete-install.sh
```

Review the generated `.env` before starting. Keep `REDROID_BIND_IP=127.0.0.1`, use the loopback Docker API bridge, and configure HTTPS/reverse proxy before public access. Optional model-based automation can use local Ollama; command mode does not require a paid API key.

## 3. Verify

```bash
bash deploy/host-preflight.sh
npm run verify:production
```

For a dedicated compatible host with Docker and Redroid configured, explicitly run the destructive/live provisioning tests (they create temporary Redroid containers and delete them during cleanup):

```bash
npm run verify:live-redroid
```

Do not run the live test on a shared or production fleet unless the temporary test-device cleanup is acceptable.

## 4. Access

Start the Hub using the installer's service configuration or `npm run hub:start`. The default Hub port is 3000; use the configured secure reverse proxy if remotely accessing it. Create an account at first sign-in. The first registered account becomes the owner.

## 5. Resource sizing

Phone inventory is software-limited and configured through `MAX_DEVICES`, but simultaneous running Android containers are constrained by RAM, CPU, storage and Binder support. Increase concurrency gradually while monitoring the host. There is no unlimited free capacity guarantee.

## Verification scope

The simulated/provider regression suite can validate hub logic, isolation, task queue, security and provider contracts. Only the live Redroid test on a compatible host can confirm real Android boot, screenshot, UI read and persistence. The React/Vite frontend production build also requires successful dependency installation.

## Comprehensive verification wrapper

Run `bash deploy/verify-all.sh` to execute the Hub suite, multi-process scheduler tests, bounded randomized stress tests, syntax checks, and (when installed) the production frontend build. Live Redroid tests run only when `REDROID_REAL_TESTS=1` is set on a compatible host. The script deliberately labels missing prerequisites as skipped rather than implying that they passed.

# Chat-first Virtual Android Fleet — build target

This package is being shaped around the user's chat-driven fleet goal:

- A chat screen is the primary interface; phone fleet controls are available through natural-language-style command parsing.
- Device inventory is not artificially capped at five in the free configuration. `MAX_DEVICES=1000` is the configurable software ceiling in this package; increase it only after reviewing database/provider constraints. A software ceiling is not a promise that 1,000 Android instances can boot concurrently.
- The fleet may be grouped and targeted by explicit phone IDs/names, with group bulk start/stop/restart and per-phone result handling.
- Supported provider operations depend on provider capabilities: create, lifecycle, app launch, tap, swipe, type, back/home, wait, screenshot, screen reading, installation where supported, and health checks.
- Host resources and Android provider compatibility determine real concurrent capacity. Free mode avoids paid AI API calls; the mock provider remains a simulator. Real Redroid requires a compatible Linux host and configuration.

## Suggested command examples

- `create 20 phones named Test Phone`
- `list phones`, `count phones`, `check phone 12`
- `start phone 12`, `stop phone 12`, `restart phone 12`
- `start all phones`, `stop group QA`, `restart group QA`
- `install APK on phone 12` (provider must support it and APK must be supplied)
- `open settings on phone 12`, `tap 400 600 on phone 12`, `type ...`, `screenshot phone 12`

The chat parser is rule-based unless an optional local model is configured. Commands are only considered complete when provider operations are confirmed; simulated-provider results must not be described as real Android.

## Validation status

The automated test suite exercises mock/fake-provider logic and API behavior. A test pass is not evidence of a live Redroid deployment, internet connectivity inside Android, persistent unattended operation, or fleet-scale performance. Run the emulator doctor and real-emulator tests on the actual Linux host before treating that host as production-ready.

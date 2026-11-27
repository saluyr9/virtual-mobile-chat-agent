# Virtual Mobile AI — extracted starter

This folder contains the phone-management backend and components extracted from the AI Phone Hub master project, alongside a chat-first interface prototype.

## What the chat prototype does
- Looks and behaves like a simple chat interface.
- Queries the backend's `/api/adb/devices` endpoint for device inventory when hosted on the same origin.
- Can answer inventory/count questions from the returned device records.

## What is not implemented or verified
- Natural-language planning / general AI model connection.
- Chat-triggered phone-control operations (tap, swipe, launch, start/stop, screenshot).
- Standalone installable APK or independent cloud hosting configuration for this chat interface.
- Live integration testing against a running Redroid/ADB provider.

The existing full Phone Hub UI and backend are retained in this package for the control APIs and service integration. The chat prototype is in `chat-first/index.html` and is not wired into the original React app's main route yet.

## Original backend
See `ai-phone-hub/README.md`, `ADB_SETUP.md`, `EMULATOR_SETUP.md`, and `FREE-VIRTUAL-MASTER-REDROID-RUNNER/INSTALL.md` for setup. Backend phone data may be unavailable until the provider/emulator/ADB agent is deployed and connected.

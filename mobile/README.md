# AI Phone Hub Mobile (Android-first)

Expo / React Native client for the AI Phone Hub backend.

## Current mobile features

- Account registration and sign-in against the backend.
- Dashboard with phone, task, account-reference and network-profile counts.
- AI task composer with explicit selected-phone targeting.
- Phone selection for multi-device tasks and per-phone conversation clearing.
- Task list with cancellation, pause/resume and retry actions where supported by task state.
- Account-reference creation and linking to selected phones.
- Network-profile reference creation and assignment to one selected phone.
- Workspace refresh every 7 seconds while signed in.

## Run locally

1. Install Node.js 22+ and npm.
2. From this directory run `npm install`.
3. Start the backend from `../ai-phone-hub` with its own dependencies installed and configured.
4. Set `EXPO_PUBLIC_API_URL` to the backend URL. Android emulator development can use `http://10.0.2.2:3000`; a physical phone needs a reachable LAN URL. Use HTTPS for remote deployments.
5. Run `npx expo start --android`.

The backend must be reachable from the Android device. Register an account, then sign in.

## Important implementation boundaries

- The account screen creates safe account references only. The backend intentionally rejects passwords, cookies, OTPs, API keys and tokens; a real Google OAuth authorization integration is still required.
- The network screen creates/assigns profile references. Real traffic routing requires a supported network provider and its secure configuration; the Redroid provider currently advertises `networks: false`.
- Clearing a phone conversation deletes that phone's saved messages only. It does not delete tasks, accounts, network profiles or the phone itself. Global named workspaces and transactional cleanup are not implemented yet.
- The UI polls the backend; native push notifications and live screen streaming are not implemented yet.
- The session token currently remains in app memory and is cleared on sign-out. Production secure token storage, app attestation and release hardening are still required.
- This is a development client, not a Play Store-ready build.

## Zero-cost mode

The backend supports `FREE_MODE=1`. Its example `.env.example` disables paid AI API integrations and uses the built-in Fast Mode, which does not require an AI API key. Start the backend with the self-hosted ADB profile and connect a phone you own.

This removes required AI API charges and paid cloud-phone dependencies; it does **not** pay for your computer, electricity, internet/mobile data, or any cloud server you choose to rent. The free profile is intentionally conservative (5 device records, 1 concurrent task). It is not a tested 1,000-device deployment.

For first-device onboarding, follow the repository-level `CONNECT_FIRST_ANDROID.md`. Set `EXPO_PUBLIC_API_URL` to the backend's LAN address when testing on a physical Android phone; `10.0.2.2` is for the Android emulator only.

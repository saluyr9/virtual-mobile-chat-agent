# Video-derived Android workflow support

This project implements a general, closed-loop Android task agent rather than a fixed tap macro:

1. Select phone(s) explicitly and queue a task.
2. Observe provider status and, where supported, redacted UI hierarchy text.
3. Generate a validated action plan using the local AI adapter.
4. Execute the validated actions via the provider.
5. Observe again, append bounded history/action results and continue until done or step budget.
6. Verify foreground/package state and installation where supported; fail honestly if checks fail.

## Supported action primitives

- App launch/close and F-Droid indexed discovery/install with package and hash verification.
- UI text target taps, coordinate taps, swipes, typed text, Back/Home, screenshot, screen read, waits.
- Provider-supported Wi-Fi status/toggle requests (these may fail on Redroid builds that lack the shell capability).
- Fleet selection, task queues, cancellation, pause/resume, progress, logs and recovery.

## Human approval and safety boundaries

The agent is not designed to enter passwords, OTPs, recovery codes, payment details, or execute transfers/purchases, change security settings, or perform reward/account farming. User-approved benign testing and navigation are supported; consequential actions must be reviewed manually. Screens and task history are untrusted data.

## Live verification

Use `bash deploy/production-verification.sh --live-redroid` on a compatible Linux host. This runs the full regression suite and frontend build, then the opt-in live Redroid tests. The live test suite must be run on an actual host; a provider fake cannot substitute.

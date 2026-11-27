# Account testing with the fleet — scope, rules, and an example

The account-test workflow engine (`ai-phone-hub/workflows/account-test.mjs`,
MCP tool `account_test_run`) automates **legitimate app testing**: driving a
registration / sign-in / sign-out form on a cloud Android phone and checking
that it behaves. It exists so the operator can test their own software at
fleet scale — nothing more.

## What it may be used for

- **Your own apps** — registration, sign-in, logout and lifecycle testing of
  apps you built or operate, on devices you control.
- **Sandbox / staging environments** — a backend's test environment, a
  demo build, a mock server: anywhere the accounts are understood to be
  disposable test data.
- **Services that explicitly permit automated testing** — where the
  service's terms or a testing agreement allow scripted account creation,
  and the accounts are test accounts.

## What it must never be used for

- Creating accounts on third-party services that do not permit automated
  registration, or at any scale intended to look like real users.
- Bypassing, solving or evading CAPTCHAs, OTP/SMS/e-mail verification,
  identity checks, rate limits or any other anti-abuse control.
- Impersonation: test identities are synthetic and clearly labelled (see
  below); they must never be presented as real people.

## The human handoff rule (enforced by the engine, not by policy alone)

Every screen the engine reads is scanned for human-verification markers:
`captcha`, `verify you are human`, `security check`, `otp`,
`verification code`. On a match the workflow **stops immediately** with
status `human_handoff_required` and the matched marker in the result. No
further step runs, nothing is typed into the challenged screen, and there is
no solver integration to enable. A human completes the verification in
person, and the test can be re-run or continued manually afterwards.

## Test identities

The engine's `TestDataStore` generates identities that are obviously test
data:

- names prefixed **Fleet Test** (e.g. `Fleet Test a1b2c3`),
- usernames like `fleettesta1b2c3`,
- e-mail addresses at **example.invalid** — a reserved TLD that can never
  receive mail, so a test registration can never spam or claim a real
  inbox,
- passwords generated per record, stored only in the (optional) store file
  at mode 0600, and never written into workflow step results.

Workflow steps reference fields with `{{field}}` placeholders
(`{{email}}`, `{{name}}`, `{{username}}`, `{{password}}`, `{{firstName}}`,
`{{lastName}}`, plus any custom string fields you put in the record).

## Step vocabulary

| Step | Effect |
|---|---|
| `{do:'open_app'}` | open the workflow's `appPackage` (or `step.app`) |
| `{do:'tap', x, y}` | tap coordinates |
| `{do:'tap_text', text}` | read the screen, tap the centre of the element whose text/description matches; fails honestly if the provider cannot read the screen |
| `{do:'type', text}` | type text, with `{{field}}` substitution |
| `{do:'wait', ms}` | wait (capped at 10 s) |
| `{do:'expect_text', text}` | fail the workflow (with a screenshot) if the text is not on screen |
| `{do:'screenshot', label}` | capture a screenshot under a label |
| `{do:'back'}` / `{do:'home'}` | press back / home |

A failed step stops the workflow with status `failed` and the reason in
that step's `detail`. Screenshots are returned as labels in the result.

## Example: test a registration form in your own app

MCP tool call `account_test_run` on an owned, online phone whose provider
device runs **your** app (`com.example.myapp` — replace with your own
package), against your staging backend:

```json
{
  "deviceId": "<hub phone id>",
  "appPackage": "com.example.myapp",
  "steps": [
    { "do": "open_app" },
    { "do": "tap_text", "text": "Email" },
    { "do": "type", "text": "{{email}}" },
    { "do": "tap_text", "text": "Name" },
    { "do": "type", "text": "{{name}}" },
    { "do": "tap_text", "text": "Password" },
    { "do": "type", "text": "{{password}}" },
    { "do": "tap_text", "text": "Create account" },
    { "do": "expect_text", "text": "Welcome" },
    { "do": "screenshot", "label": "after-signup" }
  ]
}
```

A passing run returns `status: "passed"` with every step `ok: true`. If
your staging app shows a verification challenge, the same call returns
`human_handoff_required` instead — that is the system working as intended:
complete the challenge by hand, or disable it in your *staging* build
(never by asking the engine to bypass it).

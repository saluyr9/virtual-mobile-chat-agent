# TestingBot Open-Source Programme — Application Kit

STATUS: PREPARED, NOT SUBMITTED. Every step below that touches an external
service is performed by the project owner (or by Muse only after the owner
approves the exact step and provides their own details).

Programme (verified 2026-11-27, https://testingbot.com/open-source):
unlimited automated runs, 2 parallel sessions, real iOS/Android devices,
Appium supported. Eligibility: public repository (GitHub/GitLab/Bitbucket),
OSI-approved licence, actively maintained project, clear README,
non-commercial. No credit card. Approval usually takes a couple of business
days. A README mention/badge is asked in return (snippet in step 4).

## Step 1 — Publish the repository (owner)

The public export is prepared locally as a git repository
(`public-repo/`, 317 files, secret-scanned, MIT licence, README, ROADMAP).
To publish:

- Create a free account at github.com (or gitlab.com) if you do not have one.
- Create a new EMPTY public repository, e.g. `virtual-mobile-chat-agent`
  (no README/.gitignore initialised — the export already contains them).
- Push the prepared export, from any computer:
  `git -C public-repo remote add origin <YOUR_REPO_URL>` then
  `git -C public-repo push -u origin main`.
  (Alternatively, give Muse a fine-grained access token for that one
  repository through the secure vault and Muse pushes from here.)

## Step 2 — Create the TestingBot account (owner)

Sign up for the free account at https://testingbot.com with your own email
and password. Do not share the password with anyone, including in chat.

## Step 3 — Submit the open-source application (owner, or Muse with the
## owner's approval while the owner is signed in)

Form: https://testingbot.com/open-source — paste-ready text:

Project name: Virtual Mobile Chat Agent (AI Phone Hub)

Repository URL: [YOUR PUBLIC REPO URL]

Project description:
"Virtual Mobile Chat Agent is an open-source (MIT) self-hosted hub for
controlling Android devices through an API and an MCP bridge, so AI
assistants and developers can create, manage and automate Android phones
for legitimate app testing. It includes a fleet layer that enrols
contributor machines as Android nodes, an account-testing workflow engine
with a strict human-verification handoff (it never bypasses CAPTCHAs), and
providers for local Redroid hosts, remote ADB endpoints, cloud phones and
Appium device clouds. The project is non-commercial and maintained by its
contributors. We would use TestingBot's real Android devices to run our
Appium-based app-testing workflows against real hardware for the first
time; our hub already ships a tested Appium provider for exactly this."

## Step 4 — After approval

1. Add this line to the README's testing section (the mention TestingBot
   asks for): "Real-device testing for this project runs on
   [TestingBot](https://testingbot.com), whose open-source programme
   supports this project."
2. In the TestingBot dashboard, copy your key and secret. Give them to
   Muse ONLY through the secure vault (never in chat).
3. Muse then configures the hub (values go into the hub's private .env,
   never into the repository):
   - PROVIDER=appium (on a hub instance used for device testing)
   - APPIUM_HUB_URL=https://hub.testingbot.com/wd/hub (key/secret are
     supplied separately and sent as an Authorization header by the
     provider; they are never logged)
   - APPIUM_CAPS={"platformName":"Android","appium:deviceName":"Galaxy S23","appium:platformVersion":"13","appium:automationName":"UiAutomator2"}
     (device name/version adjusted to what the account offers)
4. First real-device verification (Muse, via MCP): create a phone,
   take a screenshot, read the screen, run the prepared account-test
   workflow against a permitted test app, and report the evidence —
   including any failure, exactly as observed.

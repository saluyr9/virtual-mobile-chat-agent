# Sponsorship and infrastructure support

> **Status of this document:** preparation only. Nothing in this file has
> been submitted anywhere. Every draft below is headed accordingly and
> contains bracketed placeholders (`[OWNER NAME]`, `[REPOSITORY URL]`,
> `[CONTACT EMAIL]`) where the project owner's personal details belong.
> Submitting any application requires the project owner's explicit
> approval, in person, with their own details.

## The ask

Virtual Mobile Chat Agent is an open-source (MIT) project that turns
ordinary Linux machines into a fleet of real, controllable Android
devices for app testing and automation, orchestrated by an AI agent
through an MCP bridge. The software is complete and tested; what the
project does not have is its **first external machine**.

We are looking for **one** of:

1. **One KVM virtual machine** — 8–16 GB RAM, 4+ vCPUs, 60+ GB disk,
   full root, Ubuntu 24.04, where the `binder_linux` kernel module can
   be loaded (any genuine KVM/bare-metal host qualifies; LXC/OpenVZ
   containers cannot). Used to run 2–8 Redroid Android containers as a
   fleet node. A smaller machine (4 GB) still helps: it runs the node
   doctor + enrolment path and 1 light device if binder loads.
2. **Device-testing programme access** — an open-source plan / device
   minutes at an Appium device cloud (BrowserStack, Sauce Labs,
   LambdaTest), used by the project's account-test workflow engine
   against real devices.
3. **A donated physical machine** (mini-PC, old desktop, single-board
   computer) joining the fleet as a contributor node — the contributor
   keeps physical control and can revoke/stop at any time.

## Why open source

The project is MIT-licensed (see `LICENSE`). The hub, the fleet layer,
the node agent, the capacity estimator and the test suite are all in
this repository. Infrastructure research the project produced — a
51-entry, source-verified catalog of free/paid Android compute options
with honest verdicts — is published in the repo as well
(`ai-phone-hub/resource-catalog.json` and the research documents), so
the community benefits even where the answer was "this does not work".

## What a sponsor gets

- Acknowledgement in the project README and on the project page
  (`docs/index.html`), with a link, for as long as the sponsorship runs.
- A named fleet node (the sponsor chooses the node label).
- The project's first-real-Android verification report (Phase 3 of
  `ROADMAP.md`) will credit the infrastructure that made it possible.
- Honest reporting: utilisation figures come from the hub's own
  capacity accounting, not from marketing copy.

## Security posture

- Docker (2375) and ADB (5555) are bound to the node's **loopback
  only** and reached from the hub exclusively through SSH tunnels.
  Nothing Android-related is exposed to the public internet.
- Contributor nodes enrol with a shared enrolment token and receive a
  per-node credential; only its SHA-256 hash is stored on the hub.
  Revocation is immediate and disables the node.
- The node agent opens no listeners, installs nothing, and reports
  host specs/health only. Android containers are created by the hub
  through the owner's tunnel, only on hosts the owner prepared with
  the project's setup script after explicit consent.
- The account-test engine automates only the operator's own apps,
  sandbox environments and services that permit automated testing,
  with synthetic test identities (example.invalid). It stops and hands
  off to a human on any CAPTCHA/verification screen and never attempts
  to bypass one. No spam, no reward abuse, no third-party account
  automation.

## Exit and migration plan

- The fleet registry is a single JSON file; a sponsor's node is removed
  with one MCP call (`fleet_remove_node`) after its devices are
  deleted, or disabled instantly with `fleet_revoke_node`.
- Devices hold no irreplaceable data: test devices are recreatable by
  design, and the hub's database (SQLite) is a single file the owner
  backs up independently.
- If sponsorship ends, the fleet simply reports less capacity. Nothing
  in the project depends on any single sponsor, provider or machine,
  and the hub runs standalone on the owner's own hardware with the
  `oracle`, `remote-adb` or local providers.

---

# Prepared draft applications

Each draft describes the project truthfully: it is small and new, it
has no community metrics yet, and its software has not yet run on live
third-party infrastructure. No draft invents users, stars, downloads
or partners.

## Draft (a) — OSU Open Source Lab hosting request

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> Subject: Hosting request — Virtual Mobile Chat Agent (open-source Android device fleet for app testing)
>
> Hello OSU OSL team,
>
> I am the maintainer of Virtual Mobile Chat Agent ([REPOSITORY URL]),
> an MIT-licensed open-source project that provides a self-hosted hub
> for running and automating real Android devices (Redroid containers)
> across a fleet of Linux machines, controlled through an MCP bridge by
> an AI agent. It is aimed at open-source app developers who need real
> Android test devices without a commercial device cloud.
>
> Project facts, stated plainly: the project is new and small. The
> software (hub, fleet orchestration, contributor node agent, capacity
> estimator, account-test workflow engine) is complete and covered by
> an automated test suite in the repository. It has not yet run on live
> external infrastructure — that is exactly what this request is for.
> We have no user metrics to report yet and will not invent any.
>
> Request: one KVM virtual machine (8–16 GB RAM, 4 vCPUs, ~100 GB
> disk, Ubuntu 24.04, root) on which the binder_linux kernel module can
> be loaded, to host the project's first public fleet node (2–8 Android
> test devices). The node runs only loopback-bound Docker/ADB reached
> through SSH tunnels; no public services are exposed. We are happy to
> accept a smaller VM to start and to report utilisation honestly.
>
> The project is licensed under the MIT License and developed in the
> open. We would acknowledge OSU OSL in the README and project page.
>
> Maintainer: [OWNER NAME], [CONTACT EMAIL]. Project: [REPOSITORY URL].

## Draft (b) — FOSSVPS application

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> Forum/identity note for the owner: FOSSVPS applications are made by
> FOSS developers with an established LowEndTalk/LowEndSpirit presence
> (3+ months, quality posts). If that presence does not exist yet, this
> application is premature — build the forum history first.
>
> Hello,
>
> I am [OWNER NAME] ([FORUM USERNAME]), maintainer of Virtual Mobile
> Chat Agent ([REPOSITORY URL]), an MIT-licensed open-source project:
> a self-hosted hub that orchestrates real Android devices (Redroid)
> across Linux machines for open-source app testing, with a
> contributor-node agent, an honest capacity estimator and an
> automated test suite, all in the public repository.
>
> I am applying for one free KVM VPS to host the project's first fleet
> node. The workload: Docker + Redroid Android containers (the host
> needs to load the binder_linux module — a genuine KVM VM should; I
> will verify with the project's read-only node-doctor script and
> report the result either way). Expected use: 1–2 light Android test
> devices on a 4 GB VPS, loopback-only Docker/ADB over SSH tunnels, no
> public services, no commercial use, no mail, no proxy/VPN traffic.
>
> The project is new and small; I am its maintainer and an active FOSS
> developer. I will acknowledge FOSSVPS in the project README and
> report back on whether binder works on your nodes, which is useful
> information for other Android-in-container projects.
>
> Contact: [CONTACT EMAIL]. Repository: [REPOSITORY URL].

## Draft (c) — Evolution-Host sponsorship email

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> Subject: Free VPS sponsorship application — open-source Android testing project
>
> Hello Evolution-Host team,
>
> I maintain Virtual Mobile Chat Agent ([REPOSITORY URL]), an
> MIT-licensed open-source project that turns Linux machines into a
> managed fleet of real Android devices (Redroid containers) for app
> testing, orchestrated through an MCP bridge. I am applying for your
> free VPS sponsorship for open-source projects.
>
> What we would run: one fleet node — Docker with Redroid containers
> (requires a KVM VM where binder_linux can be loaded), loopback-only
> Docker/ADB reached by SSH tunnel, a handful of Android test devices
> for open-source app testing. No public services, no commercial use.
>
> The project is new and small, with a complete, tested codebase and
> no user metrics yet — I would rather say that plainly than inflate
> numbers. In return we will place your acknowledgement/backlink on
> the project page and README (as your programme requests), name the
> node after you if you wish, and publish our first-device
> verification results crediting your infrastructure.
>
> Maintainer: [OWNER NAME], [CONTACT EMAIL]. Project: [REPOSITORY URL].

## Draft (d) — BrowserStack open-source programme application

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> Programme: BrowserStack Open Source (free App Automate / Live access
> for open-source projects).
>
> Project name: Virtual Mobile Chat Agent
> Repository: [REPOSITORY URL]
> License: MIT
> Maintainer: [OWNER NAME] — [CONTACT EMAIL]
>
> Description: An open-source, self-hosted hub for running and
> automating real Android devices across a fleet of machines,
> controlled by an AI agent over MCP. It includes an account-test
> workflow engine that runs scripted registration/login/UI test flows
> on real devices using synthetic test identities, stopping for human
> handoff on any verification screen.
>
> What we would use BrowserStack for: our Appium provider
> (`PROVIDER=appium`, W3C WebDriver) runs the workflow engine against
> real devices in App Automate. Access under your open-source
> programme would let us verify the provider and the engine against
> genuine devices and publish the results in the repository. The
> project is new and small; we have no usage metrics yet and expect
> modest, bursty usage (test runs, not continuous load).

## Draft (e) — Sauce Labs open-source programme application

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> Programme: Sauce Labs Open Sauce (open-source programme).
>
> Project name: Virtual Mobile Chat Agent
> Repository: [REPOSITORY URL]
> License: MIT
> Maintainer: [OWNER NAME] — [CONTACT EMAIL]
>
> Description: An open-source hub that orchestrates real Android
> devices — self-hosted Redroid nodes, cloud phones and Appium device
> clouds — behind one provider contract, with an account-test workflow
> engine (synthetic test identities, human handoff on verification
> screens, never any bypass) and an MCP bridge for AI-agent control.
>
> What we would use Sauce for: verifying our Appium provider against
> the Real Device Cloud (W3C WebDriver sessions) and running the
> workflow engine's test flows on real devices; results and any
> provider fixes would land in the public repository. The project is
> new and small with no metrics yet; expected usage is small and
> bursty.

## Draft (f) — Generic one-page technical proposal (NLnet-style grants)

**DRAFT — NOT SUBMITTED — requires the project owner's approval and personal details**

> **Project:** Virtual Mobile Chat Agent — open infrastructure for
> real Android test devices.
> **Applicant:** [OWNER NAME], [CONTACT EMAIL]. **Repository:**
> [REPOSITORY URL]. **License:** MIT.
>
> **Problem.** Testing Android apps on real devices is locked behind
> commercial device clouds priced per minute, or behind maintaining
> physical device racks. Open-source developers — especially in the
> Global South — are priced out of real-device testing, and AI-agent
> tooling has no open, self-hostable device layer to build on.
>
> **What exists.** A working, MIT-licensed system: a multi-user hub
> with a durable task scheduler and an MCP bridge; a provider contract
> with implementations for self-hosted Redroid nodes, ADB endpoints,
> VSPhone cloud phones, Oracle Cloud hosts and Appium device clouds; a
> fleet layer that turns ordinary Linux machines into enrolled,
> revocable, capacity-accounted Android nodes; an honest capacity
> estimator (it refuses to promise devices a host cannot run); and an
> account-test workflow engine with synthetic identities and a hard
> human-handoff rule on verification screens. The automated suite
> (280+ tests) is in the repository.
>
> **What funding/hosting would unlock.** Phase 3 of the roadmap: the
> first external node and a published, end-to-end verification of a
> real Android device created and driven by the hub; then measured
> density data (real per-device RAM/CPU) released openly so other
> projects can plan Redroid fleets on evidence instead of folklore —
> our research found no controlled published density measurements.
>
> **Deliverables.** (1) First-node verification report with raw
> evidence. (2) Measured capacity dataset + recalibrated open
> estimator. (3) Hardened contributor-node onboarding (signed agent
> releases). All outputs public, in the repository, under MIT.
>
> **Honest scope.** This is a small, young project. The request is for
> the missing ingredient — one real machine / device access — not for
> scale the project has not earned yet.

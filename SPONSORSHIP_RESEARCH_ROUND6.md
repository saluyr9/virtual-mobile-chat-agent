# Round 6 — Sponsorship / OSS Infrastructure Research

Research date: 2026-11-27. Project needs — NODES: root + privileged Docker + loadable `binder_linux` on KVM/bare metal, or `/dev/kvm`. TESTING: real Android devices via Appium/WebDriver sessions.
Categories used per item, separating *programme exists* from *this project qualifies / is technically compatible*.

## Summary

- **Best new TESTING finds:** TestingBot OSS (verified in detail — unlimited, 2 parallels, real Android, Appium) and BrowserStack OSS (lifetime, 5 users / 5 parallels, real devices; current page no longer names App Automate explicitly). Sauce Open Sauce still stated in Sauce's official support policy but has no visible current application page. LambdaTest/TestMu OSS page is vague on limits.
- **Best NODE finds remain OSU OSL** — especially its AArch64 OpenStack form (Ampere, KVM, self-managed OpenStack access, SSH key) and its x86 OpenStack/Ganeti hosting; unmanaged means full control subject to keeping an OSL sudo account. Whether OSL will pass through `/dev/kvm`, privileged Docker or allow loading `binder_linux` inside a VM is **not stated anywhere — FREE BUT NOT YET TECHNICALLY VERIFIED**, and must be asked explicitly in the application. FOSSVPS is real but tiny (2 vCPU/4 GiB), reputation-gated, NAT-only, and virtualisation type unspecified.
- **Startup credits:** only Microsoft is reachable by an unfunded individual founder in meaningful-but-small amounts ($200 immediately, $5,000 after business verification; higher milestones are usage-gated, and a payment card IS required). Google Scale and AWS Portfolio are equity/provider-gated. All three clouds *can* technically host KVM (Azure nested-virt SKUs, GCP `--enable-nested-virtualization`, AWS `.metal` bare metal) — but binder/Redroid inside them is unverified, and AWS non-metal EC2 does not expose nested virt.
- **Grants:** NLnet is the only grant in scope genuinely open to an individual with a new project (€5k–€50k, scale-up possible). Sovereign Tech Fund is for existing, prevalent base technologies only (minimum >€50k, no prototypes, no user-facing apps) — a new Android-fleet project does not qualify today.
- **Nothing in sections B or E gives root + KVM:** GCC Farm, Debian porterboxes, Zuul/OpenDev, tilde/SDF are all shared/no-root or project-scoped — UNSUITABLE for nodes, some useful for porting/CI only.

## Findings

### A. Free real-device testing for open-source projects

#### A1. BrowserStack Open Source — FREE BUT NOT YET TECHNICALLY VERIFIED (App Automate scope) / programme VERIFIED FREE
- Official: https://www.browserstack.com/open-source (read 2026-11-27)
- Current page: "lifetime access" for the duration of the project; **5 users and 5 parallels**; 3,500+ browsers and devices; products listed are **Live, Automate and Percy** ("unlimited testing on desktop and mobile").
- Gap: the current page does **not** explicitly name **App Live / App Automate**. BrowserStack's 2018 press release announcing the programme said all products including App Automate and real-device cloud were included, but do not rely on the 2018 text — confirm App Automate inclusion in the application reply before planning Appium-on-real-device CI around it.
- Eligibility as stated on the page: an open-source project; the page does not publish a specific licence list or public-repo test in the text fetched. Apply via the open-source page signup.
- Verdict: exists and is generous; this project's eligibility is plausible (public OSS), App Automate scope unconfirmed on the current page.

#### A2. Sauce Labs "Open Sauce" — FREE BUT LIMITED / application route UNVERIFIED
- Official evidence: https://saucelabs.com/doc/support-policy — "we give free unlimited use Sauce Labs accounts for individuals or organizations working on bonafide Open Source projects"; support for Open Sauce users is limited to account-related issues.
- No current dedicated Open Sauce signup/eligibility page was found on saucelabs.com in this round; historical terms (5 concurrency, unlimited minutes, public results) come from old third-party/community sources and were **not** re-verified on an official current page.
- Sauce does sell a Real Device Cloud and supports Appium, so *if* an Open Sauce account includes RDC it fits TESTING — that inclusion is UNVERIFIED.
- Verdict: programme still referenced officially; treat application route and real-device inclusion as to-be-confirmed by contacting Sauce.

#### A3. LambdaTest (now TestMu AI) Open Source — FREE BUT LIMITED / limits UNVERIFIED
- Official: https://www.lambdatest.com/open-source (read 2026-11-27, page now branded TestMu AI)
- Page offers "free licenses, mentorship, and dedicated support" for OSS and a **$250,000 grant for open-source projects/contributors building solutions for the QA and Testing community** — note that grant is scoped to QA/testing tooling, not to arbitrary OSS projects using the platform.
- The fetched page contains an ambiguous line about projects "created in or receiving significant contributions from India" under "Projects we support" — eligibility geography could not be clarified from the page; do not assume worldwide OSS eligibility.
- The ordinary free plan (not OSS) is only **100 lifetime automation minutes** (per TestMu/LambdaTest plan pages summarised in search results) — do not confuse it with the OSS licence.
- No published OSS limits (parallels, real-device minutes) were found on the official page. Verdict: apply and get limits in writing; UNVERIFIED on real-device/Appium entitlement.

#### A4. Other device clouds
- **TestingBot — VERIFIED FREE AND COMPATIBLE (for TESTING).** Official: https://testingbot.com/open-source (read 2026-11-27). Free forever for active OSS: **unlimited automated test runs, 2 concurrent tests, 6,100+ browser/device combinations, real iOS and Android devices, Selenium/Cypress/Playwright/Puppeteer/Appium/Espresso/XCUITest/Maestro**. Eligibility, explicitly: publicly hosted repo (GitHub/GitLab/Bitbucket), **OSI-approved licence** (MIT/Apache-2.0/GPL/BSD named), actively maintained with recent commits, clear README, not a commercial/closed product. Apply: create free account (**no credit card**), submit repo URL + description; approval "usually within a couple of business days"; in return they ask for a README/website/docs mention/badge. This is the cleanest verified OSS device offer in this round.
- **HeadSpin, Kobiton, SmartBear BitBar, pCloudy — UNVERIFIED - CANNOT CONFIRM.** No OSS programme page was found on their official sites in this round; only trials/paid plans are publicly evident (e.g. BitBar 14-day trial, Kobiton from paid tiers, pCloudy trial). Do not list them as OSS-free options.

### B. ARM compute for OSS

#### B1. Works on Arm / Arm Developer Program — original route SHUTDOWN OR NO LONGER AVAILABLE; current programme FREE BUT LIMITED (no machines)
- Historical model: Arm + Packet/Equinix Metal bare-metal Ampere cluster, applied for by GitHub issue in the WorksOnArm cluster repo. **Equinix Metal was sunset 30 June 2026** (Equinix announcement; Data Center Dynamics coverage), so that application route is dead.
- Arm's 2022 Works on Arm relaunch (https://newsroom.arm.com/news/works-on-arm-developer-access-to-arm-based-instances) routed access through cloud providers (AWS, Equinix, Google Cloud, Microsoft Azure, Oracle, Tencent) — i.e. through those providers' own free tiers/credits, not a single Arm-run fleet.
- Current Arm Developer Program (https://developer.arm.com/arm-developer-program): free to join; benefits are tools, on-demand labs, learning paths/Coursera, community/expert access. **No cloud VM/bare-metal entitlement is promised on the current programme pages found.**
- Practical successor for free Ampere machines: **OSU OSL AArch64 hosting** (Ampere-partnered, see D3) — that is now the concrete "apply and get an Arm VM" route. Oracle's Arm Accelerator / OCI Always Free Ampere A1 was a 2021 programme; its current state was not re-verified this round (rounds 1–5 covered OCI free tier) — UNVERIFIED as a distinct current programme.
- Verdict: do not apply to "Works on Arm" expecting machines in Nov 2026; use OSU AArch64 or cloud Arm free tiers.

#### B2. Arm Virtual Hardware (AVH) — PAID (with TEMPORARY trial); UNSUITABLE for fleet nodes, niche for firmware/model work
- Official support: https://support.avh.corellium.com/getting-started/access
- AVH is Corellium-based **modelling/virtual prototyping of Arm systems** (virtual devices for embedded/IoT/automotive/phone-like targets, pre-silicon and firmware development) — it is not a general Linux cloud VM, not a real Android device cloud, and not a host for privileged Docker/KVM fleet nodes.
- Terms found: **30-day free trial, up to 100 core-hours, 15 active cores, 25 device slots**; thereafter **$0.50 per core-hour**; unquantified discounts "available for open-source software development and other non-commercial, academic, or research usage" — amount/process UNVERIFIED.
- Verdict: relevant only if the project needs modelled Arm targets for low-level work; PAID beyond trial.

#### B3. Other vendor OSS hardware programmes — quick verdicts
- **Ampere developer programme:** no standalone current Ampere-run free cloud was verified; Ampere's visible OSS machine access is *via OSU OSL AArch64* (Ampere is the named partner there). Direct Ampere programme = UNVERIFIED.
- **SiFive:** sells HiFive boards / datacenter dev platforms (https://www.sifive.com/development-platforms); no free cloud/remote-access OSS programme found — PAID hardware, UNSUITABLE for this need.
- **RISC-V:** RISC-V International's Developer Boards programme historically gave away physical boards to proven OSS contributors with upstream-impact plans (https://riscv.org/blog/announcing-risc-v-internationals-expanded-developer-boards-program-heres-how-to-participate-riscv-international/) — physical dev boards for RISC-V porting, not cloud, not Android-fleet relevant; current round status UNVERIFIED. PLCT/RISC-V labs offer CI access by request per older talks — UNVERIFIED current.

### C. Startup credit programmes (individual founder)

Common technical note: credits buy ordinary cloud VMs. **Azure:** nested virtualisation only on specific SKUs (Dv3/Ev3 and later D/E v4/v5 families per Microsoft Learn VBS/ACU tables) — choose those or there is no `/dev/kvm`. **GCP:** Compute Engine supports nested virt via `--enable-nested-virtualization` (Intel VT-x exposed; only KVM hypervisor supported in L1). **AWS:** standard EC2 does **not** expose nested virtualisation; only `.metal` instances give direct hardware/KVM — and .metal is expensive, so $1k Founders credit evaporates. On all three, **privileged Docker + loading `binder_linux` in the guest is NOT YET TECHNICALLY VERIFIED** — nested KVM ≠ a guarantee the host kernel config permits binder; Redroid-in-VM must be smoke-tested in the credit window.

#### C1. Microsoft for Startups (Founders Hub) — TEMPORARY / CARD REQUIRED; FREE BUT LIMITED at entry tiers
- Official: https://learn.microsoft.com/en-us/startups/standard-benefits/unlock-more-benefits and application overview https://learn.microsoft.com/en-us/startups/microsoft-for-startups/application (read 2026-11-27)
- **Current milestone structure (supersedes older $1k/$5k/$25k/$150k tier tables still circulating):**
  - Milestone 1: **$200** — sign up for Azure, verify identity with a **personal LinkedIn account** (no business accounts); if business verification isn't completed within 90 days or by $200 cumulative usage, sponsorship is cancelled and subscription converts to pay-as-you-go.
  - Milestone 2: **$5,000** — complete **business verification** (startup is a registered legal entity); must reach Milestone 3 conditions within 180 days of verification or sponsorship is cancelled.
  - Milestone 3: **$25,000** — ≥5 Azure workloads each >$1 spend sustained 60 days.
  - Milestone 4: **$50,000** — ≥7 workloads, 60 days.
  - Milestone 5: **$150,000** — ≥10 workloads and ~$3,000/month Azure usage sustained 60 days. No separate application; auto-evaluated.
  - Investor Network (referral code) path can start higher / up to $150k, but is not required for entry.
- Eligibility: privately held, for-profit; develops a software product/service it owns; HQ in a country where Azure is available; ≤$350,000 lifetime free Azure credits; not Series C+; not an educational institution, government org, consultancy or agency; no crypto mining.
- Application requires: valid **personal** Microsoft account with no prior Azure account, registered startup name matching legal documents, address, and **payment information (card number etc.) — so CARD REQUIRED even for the first $200.** No funding is required for the non-investor path.
- Verdict for an individual founder: genuinely gettable **if** they have (or form) a registered legal entity for Milestone 2+ and a personal LinkedIn; without an entity you stall at $200/90 days. Azure VMs on nested-virt SKUs could in principle host KVM nodes — binder unverified.

#### C2. Google for Startups Cloud Program — Start: FREE BUT LIMITED ($2k); Scale: UNSUITABLE for unfunded founder (equity-gated)
- Official: https://cloud.google.com/startup (and /startup/web3, /startup/ai pages, read 2026-11-27)
- **Start tier:** up to **$2,000**, valid 1 year. For pre-funded tech startups: working MVP, clear business model, plans to seek venture funding soon, **founded within last 24 months**, no prior Google Cloud credits beyond free trial.
- **Scale tier:** up to **$200,000 over 2 years** (Year 1: 100% up to $100k; Year 2: 20% up to another $100k). Requires **verifiable equity funding**: Pre-Seed/Seed within last 5 years or Series A within last 12 months, founded within last 5 years, ≤$4–5k prior GCP credits. Google explicitly states non-venture funding — **private equity, bank loans, government innovation grants, prize money, crowdfunding, angel/friends-and-family — does NOT qualify for Scale.**
- **Scale AI tier:** up to **$350,000** (Year 1 up to $250k) for AI-first, VC-funded (Seed–Series A) startups using Vertex AI/Gemini as foundation of the product, founded within 10 years.
- Application needs a Google Cloud billing account ID; acceptance is at Google's sole discretion; nonprofits, dev shops, consultancies, agencies, gov/edu are excluded — note a pure OSS *nonprofit-style* project without a company/funding story fits neither tier well; Start needs a startup intending to raise.
- Technical: GCP nested virt is officially supported (see common note) — best-documented KVM path of the three; binder still unverified.

#### C3. AWS Activate — Founders: FREE BUT LIMITED / TEMPORARY; Portfolio: provider-gated
- Official: https://aws.amazon.com/startups/credits/ (read 2026-11-27)
- **Founders (self-funded, apply direct, no Org ID):** **$1,000 to start; select startups may qualify for up to $5,000 over time.** Requirements: new to Activate credits, self-funded, fully functioning company website, founded in past 10 years. Programme-wide: pre-Series B and **AWS account on the Paid Tier Plan** (i.e. a billing/card-backed account — CARD REQUIRED in practice).
- **Portfolio:** up to **$200,000**, amount set by the Activate Provider's package (AWS's own examples include $25k pre-seed / $100k seed packages). Requires an **Org ID from an Activate Provider** (accelerator/angel/VC/startup org), pre-Series B, most recent round within last 12 months if raised, website, founded <10 years, no prior Activate credits of equal/greater value.
- **AWS Credits for AI Startups:** $200k+, invite-only via account manager — not self-serve.
- Technical: only EC2 `.metal` gives KVM (see common note) — Portfolio-scale credits could fund .metal nodes; Founders $1k cannot meaningfully. Verdict: Founders is gettable by an individual with a website + company story; it does not solve NODES.

#### C4. NVIDIA Inception — FREE BUT LIMITED; not a compute grant
- Official programme page: https://www.nvidia.com/en-us/startups/ (terms summarised from official page/FAQ via secondary guides checked 2026-11-27; NVIDIA does not publish credit amounts)
- What it actually gives: membership benefits — **cloud credits from NVIDIA and partners (amount unpublished, portal-dependent)**, **preferred pricing (a rebate via suppliers) on select NVIDIA hardware/software**, free self-paced DLI courses + discounted workshops, partner offers, and investor exposure via Inception Capital Connect. **No cash, no funding, no guaranteed GPUs, no published credit figure.**
- Eligibility: officially incorporated company **<10 years old**, working website, at least one developer / actively founder-run, clear use case for NVIDIA technology; any funding stage, revenue not required; excluded: consultancies/outsourced dev firms, crypto-associated, cloud service providers, resellers/distributors, public companies. Free, no equity, rolling applications; pitch deck helps.
- Relevance here: an Android-fleet project has no obvious NVIDIA-technology use case unless it adds GPU/AI features — eligibility on that criterion is doubtful, and even if accepted it yields no KVM/bare-metal entitlement. Verdict: UNSUITABLE as a node source; opportunistic perks only.

### D. Grants and infrastructure sponsorship

#### D1. NLnet Foundation (NGI) — VERIFIED grant route for individuals; money for work, not a compute service
- Official: https://nlnet.nl/funding.html (read 2026-11-27)
- NLnet grants: **€5,000–€50,000 per grant, with possibility to scale up if there is proven potential**; cost-recovery (not commercial rates); plus support services depending on fund (security/accessibility audits, mentoring, licensing advice).
- **Anyone can apply in principle: individuals, research orgs, nonprofits, public institutions, companies of any size.** All projects must be free/libre/open source: scientific outcomes open access, software/hardware published under a recognised FOSS licence **in its entirety**.
- Process: back-to-back open calls via the proposal form; deadline on the **1st of every odd month** per NLnet's apply pages (fund-specific pages vary — check the specific fund; the official funding page fetched states recurring deadlines). Fund-specific ceilings differ (e.g. NGI Zero Commons has allowed first proposals up to €50k and larger follow-ons for proven projects per its fund pages) — do not quote a single universal cap beyond the €5k–€50k headline.
- Relevance: high *if* the Android-fleet work is framed as open-internet infrastructure (e.g. open, decentralised device-testing infrastructure, supply-chain/security work for the specific active funds like CodeSupply). It funds **development work**, from which the founder could pay for servers — it is not itself hosting. Verdict: the strongest grant fit in this round for an individual.

#### D2. Sovereign Tech Fund (Sovereign Tech Agency) — UNSUITABLE for a new project today
- Official: https://www.sovereign.tech/programs/fund (read 2026-11-27)
- Funds **open digital base technologies** — libraries, protocols, package managers, developer/admin tooling, encryption — that are already **prevalent** (widely depended on), relevant across sectors, and underfunded. Explicitly: **"We do not finance the development of prototypes"** and currently **not** user-facing applications. Work cost must **exceed €50,000** (minimum). All code/docs must be freely reusable/modifiable/redistributable (FOSS). Applications only via its application platform, in German or English; no pre-advice on eligibility.
- A new distributed Android-fleet project is neither prevalent base technology nor >€50k of maintenance on such a technology. Verdict: revisit only if a component of the project becomes widely-depended-upon infrastructure.

#### D3. OSU Open Source Lab — application specifics — FREE BUT NOT YET TECHNICALLY VERIFIED (for binder/KVM passthrough); programme VERIFIED FREE
- Policy: https://osuosl.org/services/hosting/policy/ — hosting limited to OSS projects under an **OSI-approved licence**, open development model. OSL **prefers projects that have outgrown free hosting** (e.g. GitHub) but cannot yet pay, with **significant positive impact** and an **active development/user community**. It explicitly tries *not* to host small projects that fit on free services — **this is the main eligibility risk for a young project; the application must argue impact/community/outgrown-free-tier, not just need.**
- General hosting request form: https://osuosl.org/services/hosting/request/ — "Please give us a few days or a week to discuss and respond." Fields: name, email, **your role** (maintainer/core dev/infra lead), project name, project URL, **source code repository**, project description (what it does, who uses it), **estimated size of user community**, **organisation or fiscal sponsor**, **where hosted today and why moving** (or "no hosting yet"), services needed (checkboxes: **Virtual machines (x86)**, CI/CD resources, FTP mirroring, email, database hosting, DNS, co-location), possible contributions to cover costs (optional — "most projects are not in a position to"), hard deadline if any, anything else. Managed vs unmanaged is chosen per service.
- Hosting details: https://osuosl.org/services/hosting/details/ — two KVM platforms: **Ganeti** (long-running VMs, changes via OSL team, no public API) and **OpenStack** (full API/dashboard; clusters: **x86_64 10 compute nodes, ppc64le 15, aarch64 10**; Ceph storage ~600 TB raw x86/aarch64 cluster, SSD volumes on request, some NVMe nodes). **Unmanaged = "you control everything about your systems"**, only requirement: keep one sudo-enabled account for OSL troubleshooting; OSL won't monitor/backup unless asked. CI/CD: shared GitLab runners; **dedicated bare-metal on demonstrated need** — Inspur NE5260M5, 2× Xeon Platinum 8280 (56 cores/112 threads), 768 GB RAM, public IPs (projects provide NVMe drives for some configs); Sourceware/OpenWrt cited as users. Co-location: new projects **must help cover costs** — not free.
- **AArch64-specific form (the Ampere route):** https://osuosl.org/services/aarch64/request-hosting/ — fields: name/email/role, project name, project URL, source repo, **software licence (OSI-approved only)**, estimated community size, **description of project mission and how AArch64 supports it**, **expected usage model** (compiling, performance testing, arch-specific troubleshooting…), **anticipated duration** (ongoing/indefinite acceptable), deployment timeframe — **"Access normally takes up to 7 business days."** VM details section: **vCPUs, memory, root disk (SSD-backed Ceph), attached storage volume + type (HDD default; SSD with justification), number of VMs, distribution** (latest stable aarch64 unless specified), **OpenStack access choice (OSL creates VM, or you get OpenStack GUI/API access)**, **SSH public key**, free-text "anything else". Changes for existing projects go to aarch64-hosting-request@osuosl.org. Ticket confirmation email arrives in 5–10 minutes.
- **What materials help (inferred directly from the forms/policy):** public repo + OSI licence stated up front; community-size numbers and evidence of activity; a concrete usage model and VM sizing (don't over-ask — larger-than-listed sizes must be justified in the free-text field); for AArch64, an arch-specific reason (Android/Redroid is arm-native — state it); SSH key ready.
- **Technical gap to close in the application itself:** neither form nor policy mentions nested virtualisation/`/dev/kvm` passthrough, privileged Docker, or loading kernel modules (`binder_linux`) in a guest. An OpenStack VM gives root *inside* the VM, but Redroid needs binder in the VM's kernel and/or `/dev/kvm`. State the requirement explicitly in "Anything else we should know?" and ask whether (a) a custom kernel / module loading is permitted, (b) `/dev/kvm` passthrough or a dedicated bare-metal CI server is possible. Until OSL answers, category stays NOT YET TECHNICALLY VERIFIED. If granted a **dedicated bare-metal** server, compatibility becomes plausible (own kernel) — that is the strongest ask to make.

#### D4. FOSSVPS — application specifics — FREE BUT LIMITED; NOT YET TECHNICALLY VERIFIED for nodes
- Official: https://fossvps.org (read 2026-11-27) — project conceived Aug 2025 by Not_Oles (Tom) on LowEndTalk/LowEndSpirit; run by volunteers (msatt/Mike since Oct 2025), servers donated by hosts, Proxmox-based. Site states: to obtain a server you should **be developing open-source software** and **have a good reputation on the forums** ("If you are unknown how can we trust you?"). Rules: FOSS developers only, white-hat only, **not for commercial use**, no SLA, no excessive CPU/disk/bandwidth.
- Application specifics (from FOSSVPS's own LowEndTalk/LowEndSpirit posts, which are its application channel): apply via its form/forum route stating **what you are developing, preferably with links to previous developments**; name + email required (no anonymity); **"no history, no server"** — good reputation on LET/LES required, later posts specify **active LET or LES membership ≥3 months with quality (non-spammy) posts**; multiple registrations = ban; failing to accept the verification email locks out re-applying; VPN/throwaway-email registrations blocked.
- What you get on acceptance: **2 vCPU, 4 GiB RAM, 64 GiB disk, NAT IPv4 + IPv6 /96, Ubuntu/Debian/Alpine**, location of choice among donated nodes. Locations/end-dates are donor-bound and churn (e.g. US Buffalo to 22 Nov 2026 — already lapsed at research date; Moldova to Jan 2027; Frankfurt to Feb 2028 in later posts) — treat any specific node as TEMPORARY.
- Technical verdict: virtualisation type (KVM vs LXC) is **not stated**; NAT-only networking, 4 GiB RAM and no stated `/dev/kvm`/module rights make it unsuitable as a Redroid fleet node unless FOSSVPS confirms KVM + nested/binder — ask before relying on it. Fine as a small dev/control-plane box. Also note the 3-month forum-reputation runway: a brand-new LET/LES account cannot get one immediately.

#### D5. Software Freedom Conservancy / Open Collective — fiscal hosting only; no compute
- Conservancy: fiscal sponsorship for accepted FLOSS projects — accounting, contracts, fundraising, asset stewardship, basic legal/governance help under a negotiated agreement (and historically ~10% of revenue per community summaries — verify in agreement). **No servers/compute are part of the offer.**
- Open Collective (with a fiscal host such as Open Source Collective): transparent budgets, donations, expense payment, invoicing/tax handling for a host fee. **Money plumbing only — no compute.** (Note: Open Collective Foundation, a different 501(c)(3) host, dissolved in 2024; Open Source Collective is unaffected.)
- Verdict: useful *in combination* (receive NLnet/Sponsors money legally and pay for hosting), UNSUITABLE as an infrastructure source itself.

#### D6. GitHub Sponsors / GitHub for Startups — money / GitHub-product credit only; no compute
- **GitHub Sponsors:** cash donations from users/organisations to maintainers/projects via GitHub — money in, no compute, no programme guarantee of any amount.
- **GitHub for Startups:** current offer (official page checked via summaries 2026-11-27): **$10,000 in GitHub credits for up to 12 months** against GitHub Enterprise Cloud licences and add-ons (Copilot, Advanced Security, Actions/metered usage). Requires **affiliation with a GitHub for Startups partner (VC/accelerator/incubator) referral, outside equity funding at Series B or earlier, and being new to GitHub Enterprise** (no Enterprise in past 6 months / no prior credits). The old "20 free Enterprise seats" offer is discontinued. A payment method is required on the account.
- Verdict: neither buys cloud VMs or devices; for an unfunded OSS project Sponsors is opportunistic income only, and for Startups the partner+funding gate excludes a solo unfunded founder. (GitHub's free OSS tier/Actions for public repos was covered in earlier rounds.)

#### D7. Eclipse Foundation / Linux Foundation — heavyweight project homes; infrastructure is project-scoped, not a free VPS
- **Eclipse:** https://www.eclipse.org/projects/bring-your-project/ — process: submit a **proposal** (goals, scope, initial committers/leads, technical context) → public **community review (≥2 weeks)** → EMO provisions infrastructure (**Git, issue tracking, mailing lists, download sites, CI/CD pipelines**) → **IP/provenance & licence review** of the codebase → incubation under the Eclipse Development Process. The project becomes a **vendor-neutral Eclipse project** (ceases to be "your" project); projects are typically EPL-licensed; membership requirements apply to the sponsoring organisation (an Associate level exists for academic/research). What you get is *project* infrastructure (repos/CI/downloads), not general-purpose root VMs for a device fleet.
- **Linux Foundation:** hosting is **negotiated per project**: requires an OSI-approved licence, **support/sponsorship of an LF member**, neutral community ownership of assets (trademark, domain, GitHub org), a technical charter/governance; LF provides legal, governance, events, fundraising and CI/build infrastructure via its sub-foundations (e.g. CNCF Sandbox is the cloud-native entry route, with TOC review). There is no self-serve application for free compute.
- Verdict for both: plausible long-term homes if the project grows an industry community; **UNSUITABLE as a near-term source of fleet nodes**, and joining entails governance/IP commitments far beyond a hosting form.

### E. Community machines

#### E1. GCC Compile Farm — FREE BUT LIMITED; no root (UNSUITABLE for nodes)
- https://gcc.gnu.org/wiki/CompileFarm (direct fetch was blocked by the site's Anubis bot-check on 2026-11-27; details below are from the farm's own linked resources and multiple consistent secondary reports — marked index-level).
- Who qualifies: **any contributor to any free-software project** (not just GCC) may request an account — request by email with SSH public key, preferred login, and the free-software project(s) you contribute to. Access is **SSH to shared machines** across architectures: x86_64, aarch64, POWER (ppc64le/be), SPARC, MIPS and others (machine list at cfarm.tetaneutral.net).
- Root: **no** — it is a shared multi-user system; package installs and system changes are done by machine admins on request. That was the mission's expectation and nothing found contradicts it; treat "no root" as confirmed-by-design (shared farm) rather than from a single quotable line.
- Verdict: excellent for porting/testing builds on exotic architectures (including aarch64/POWER); UNSUITABLE for privileged Docker, kernel modules or KVM nodes.

#### E2. OpenStack community CI (OpenDev / Zuul) — UNSUITABLE for external projects
- The Zuul instance at zuul.opendev.org serves **tenants for projects hosted in the OpenDev/OpenStack ecosystem** (openstack, opendev, zuul, and a small set of affiliated tenants visible in project-config). It is CI for *those* projects' Gerrit/GitHub repos, donated-cloud-backed, with per-job node caps (e.g. max-nodes-per-job 10).
- There is no general application for an unrelated GitHub OSS project to consume OpenDev cloud capacity; becoming a tenant effectively means moving the project into the OpenStack/OpenDev governance and hosting world. Zuul itself is free software you can self-host — but then you supply the cloud.
- Verdict: only relevant if the project joins OpenStack; otherwise UNSUITABLE.

#### E3. Debian porterboxes / buildds — FREE BUT LIMITED; Debian-scoped, no root
- https://db.debian.org/machines.cgi lists porterboxes (arm64, amd64, loong64, etc.) with "public" access **for Debian Developers**; buildds are "restricted" (buildd admins only).
- Guest access exists for non-DDs via https://dsa.debian.org/doc/guest-account/ — a **Debian Developer must sponsor the request**, it is for working on Debian packaging/porting problems, time-boxed, and gives an unprivileged shell (schroot build environments), **not root and not a general-purpose dev box**.
- Verdict: if the project needs to debug Debian/arm64 package builds, a DD-sponsored guest account works; UNSUITABLE for fleet nodes or general hosting.

#### E4. Free shell/VM communities not covered in rounds 1–5 — all no-root shells; UNSUITABLE for nodes
- **SDF (sdf.org):** free user shell (NetBSD), validation via small donation; **ARPA lifetime $36** (compilers, more disk), **MetaARPA $11/quarter** (cron, tunnels, Git/Nextcloud add-ons; VPS is a paid add-on). Shared system — **no root**.
- **tilde.club and the tildeverse:** free shared Fedora/Linux shell accounts by application/SSH-key signup, personal pages/learning focus — **no root**, tiny quotas.
- **Panix and similar legacy shell providers:** paid shell accounts; no root.
- None of these can run privileged Docker, load `binder_linux`, or expose `/dev/kvm`. Verdict for all: UNSUITABLE for NODES (fine for a personal homepage/IRC presence).

## Could not verify

- BrowserStack: whether the current OSS grant still includes **App Automate / App Live** (current page lists only Live, Automate, Percy) and its exact licence/public-repo eligibility wording.
- Sauce Labs: current Open Sauce application route, concurrency/minutes, and whether the Real Device Cloud is included.
- LambdaTest/TestMu: OSS licence limits (parallels, real-device entitlement) and the meaning/scope of the "India" line on its OSS page; whether the $250k grant is open beyond QA/testing tooling.
- HeadSpin, Kobiton, BitBar, pCloudy: no OSS programme could be confirmed on official sites — marked UNVERIFIED, not "does not exist".
- Works on Arm: no current Arm-run application route found after Equinix Metal's 30 Jun 2026 sunset; Oracle Arm Accelerator's current status not re-verified.
- AVH: size/process of the advertised OSS/non-commercial discount.
- OSU OSL and all startup clouds: **`/dev/kvm` passthrough / privileged Docker / loading `binder_linux` (Redroid) — not stated by any provider; must be asked/tested.** OSL also does not publish typical x86 VM sizes on the general form (sizes are negotiated; only the AArch64 form exposes vCPU/memory/disk fields).
- FOSSVPS: whether its Proxmox VMs are KVM or LXC and whether nested virt is enabled.
- GCC Compile Farm wiki could not be fetched directly (bot-check); account/root details rest on the farm's linked resources and consistent secondary reports.
- NVIDIA Inception credit amounts: NVIDIA does not publish them; any dollar figure elsewhere is not official.

## Sources

All read 2026-11-27 (official unless noted):
- BrowserStack OSS — https://www.browserstack.com/open-source
- Sauce Labs support policy (Open Sauce) — https://saucelabs.com/doc/support-policy
- LambdaTest/TestMu OSS — https://www.lambdatest.com/open-source
- TestingBot OSS — https://testingbot.com/open-source
- Arm Developer Program — https://developer.arm.com/arm-developer-program ; Works on Arm 2022 — https://newsroom.arm.com/news/works-on-arm-developer-access-to-arm-based-instances ; Equinix Metal sunset (secondary, Data Center Dynamics) — https://www.datacenterdynamics.com/en/news/equinix-officially-retires-bare-metal-offering/
- Arm Virtual Hardware access/costs — https://support.avh.corellium.com/getting-started/access
- SiFive platforms — https://www.sifive.com/development-platforms ; RISC-V dev boards — https://riscv.org/blog/announcing-risc-v-internationals-expanded-developer-boards-program-heres-how-to-participate-riscv-international/
- Microsoft for Startups — https://learn.microsoft.com/en-us/startups/standard-benefits/unlock-more-benefits ; https://learn.microsoft.com/en-us/startups/microsoft-for-startups/application
- Google for Startups Cloud Program — https://cloud.google.com/startup ; https://cloud.google.com/startup/web3 ; https://cloud.google.com/startup/ai?hl=en ; GCP nested virtualisation — https://cloud.google.com/compute/docs/instances/nested-virtualization/enabling
- AWS Activate — https://aws.amazon.com/startups/credits/ ; EC2 bare metal — https://aws.amazon.com/blogs/aws/new-amazon-ec2-bare-metal-instances-with-direct-access-to-hardware/
- NVIDIA Inception — https://www.nvidia.com/en-us/startups/ (amounts unpublished; benefit/eligibility summaries cross-checked against secondary guides)
- NLnet — https://nlnet.nl/funding.html
- Sovereign Tech Fund — https://www.sovereign.tech/programs/fund
- OSU OSL — https://osuosl.org/services/hosting/policy/ ; https://osuosl.org/services/hosting/request/ ; https://osuosl.org/services/hosting/details/ ; https://osuosl.org/services/aarch64/request-hosting/
- FOSSVPS — https://fossvps.org ; application posts on LowEndTalk/LowEndSpirit (FOSSVPS's own channel), e.g. https://lowendtalk.com/discussion/213098/stable-free-vps-for-open-source-developers and https://lowendspirit.com/discussion/10909/welcome-to-fossvps-and-goodbye-to-nodeseek
- GitHub for Startups — https://github.com/enterprise/startups (via programme summaries checked 2026-11-27)
- Eclipse — https://www.eclipse.org/projects/bring-your-project/
- GCC Compile Farm — https://gcc.gnu.org/wiki/CompileFarm (fetch blocked by bot-check; machine list https://cfarm.tetaneutral.net/machines/list/)
- OpenDev Zuul config — https://opendev.org/openstack/project-config (zuul/main.yaml tenants)
- Debian machines / guest accounts — https://db.debian.org/machines.cgi ; https://dsa.debian.org/doc/guest-account/
- SDF — https://sdf.org (membership tiers via SDF join pages/summaries)

# Round 5 — Sandboxes, Newer Clouds, Android Density (Nov 2026 state)
Researched 2026-11-27. Categories as requested. Core distinction throughout: **a free machine existing ≠ terms permitting persistent enrolment as a node for an unrelated project.** For every learning sandbox in §A that distinction is fatal.

## Summary
- **No §A learning sandbox is a lawful persistent fleet node.** All are time-boxed (1–4 h, or 30 days with 12-h pod deletion), scoped to the exercise, and most explicitly prohibit other use. The only technically interesting ones — Killercoda (1 h, root, repeatable, no daily limit) and Play with Docker (4 h, root Docker, 5 nodes) — are ephemeral by design, and Play with Docker is now **SHUTDOWN / deprecating 1 Mar 2026**.
- **No new always-free VPS programme was verified on an official site in §B.** Ubicloud = $2.50/mo credit **with card required**, otherwise paid / self-host the AGPL control plane on your own bare metal. Civo = $250 for 1 month, **card required**. Sakura VPS = 2-week trial **on credit-card orders**. Korea: Kakao ₩300,000 new-user credit and Naver Micro / welcome credits exist in secondary reporting, but individual eligibility / card / Korean-residency gates could not be settled from an official English page — UNVERIFIED. India: AceCloud ₹20,000 / 30 days, **no card** on its official FAQ — the single clean TEMPORARY lead in §B; E2E free amount only in third-party comparisons; Utho no free tier found. Indonesia: **no free VPS tier on official pricelists — PAID** (entry ~Rp87k/mo IDCloudHost, Rp245k/mo Rumahweb VPS L in Nov 2026 pricelist reporting).
- **§C: Redroid remains the fleet engine.** Official defaults: gpu_mode `guest` (values auto/host/guest), 720×1280, dpi 320, fps 30 GPU / 15 non-GPU, overlayfs shared /data-base. Waydroid *can* run headless via nested Weston + `waydroid container start`/session + adb :5555, but is single-instance-per-host by design, Wayland-bound, and not a multi-instance fleet engine. Bliss/Android-x86 in QEMU/KVM works with adb forwarding but is a full VM per node — density an order of magnitude below Redroid. Anbox (OSS) is dead (deprecated 3 Feb 2023, repo archived 13 Feb 2024); Anbox Cloud is alive, commercial, and in 1.30.0 (17 Jun 2026) added Cuttlefish-virtualised images. Cuttlefish still requires KVM. **No peer-reviewed / official published density measurement was found** — only practitioner reports (1.2–1.5 GB idle, 12–18 per 32 GB, 1.5 CPU / 1,536 MB cgroup caps at 540×960 guest rendering), labelled as such below.

## Findings

### A. Learning / education sandboxes

#### A1 Microsoft Learn Azure sandbox — UNSUITABLE (terms prohibit) / FREE BUT LIMITED
- Free machine exists: sandbox gives free Azure resources in a Concierge subscription, no Azure subscription / no card, only a Microsoft account; environment available **4 consecutive hours**, exercises meant to be finished in ≤1 h. Source (index): https://learn.microsoft.com/en-us/answers/questions/1694061/how-can-i-get-the-azure-free-trail-account-without and FAQ pivot https://learn.microsoft.com/en-us/training/support/faq?pivots=sandbox (cited in that answer).
- Terms — decisive: “The sandbox may only be used to complete training on Microsoft Learn. Use for any other reason is prohibited, and may result in permanent loss of access to the sandbox.” Quoted verbatim on Microsoft Q&A (index): https://learn.microsoft.com/en-us/answers/questions/2183362/not-been-able-to-use-the-microsoft-learn-sandbox-f
- Renewal: reactivate a new sandbox per module (secondary reporting: limit 10/day/account — not verified on the official FAQ in this run, do not rely on it). No persistence: resources auto-cleaned up.
- Verdict: a VM exercise can briefly create a real VM, but enrolment in an unrelated fleet is exactly the prohibited “any other reason”.

#### A2 Google Cloud Skills Boost / Qwiklabs — UNSUITABLE / FREE BUT LIMITED
- Free machine exists: labs provision a **temporary GCP project with temporary credentials**, typically 30–90 min per lab, consuming credits (most labs 1–5 credits). Paid subscription $29/mo / $299/yr in older official pricing reporting; many free labs/badges exist.
- NEW evidence — recurring free credits: Google Cloud Innovators (free to join) gives **35 learning credits that renew every month** after linking a Developer Profile. Official (index): https://cloud.google.com/developers/gids2025 — “you'll receive 35 learning credits that renew every month automatically, as long as you remain a member”. Corroborated by Google Developer Program FAQ (index, developers.google.cn mirror in results).
- Students: 200 Skills credits, expire 1 year after issuance, “for learning quests only, not real GCP infrastructure” — secondary aggregator only (ourano.us), treat amount as UNVERIFIED on official site.
- Terms/scope: credits are Skills Boost lab credits, not GCP billing credits; lab projects are provisioned for the lab task, time-boxed and deleted. No basis in any source for persistent, unrelated workloads.
- Verdict: best recurring free *lab* supply in §A, still not a fleet node.

#### A3 AWS Educate — UNSUITABLE / FREE BUT LIMITED (current form is labs, not a general Starter Account)
- Official current page (verified via index/open 2026-11-27): https://aws.amazon.com/education/awseducate/ — “open to any individual, regardless of where they are in their education…”, “No credit card needed — Learners as young as 13 can register … with just an email address, gaining access to free hands-on labs”. Courses listed: Getting Started with Compute (EC2), Storage (S3), Networking (VPC), Databases (RDS), Cloud Operations — i.e. **guided labs**, each scoped to its service exercise.
- Historical Starter Account (do NOT present as current): older university pages describe a restricted starter account — us-east-1 only, limited EC2 types (t2.nano–t2.2xlarge, m4/m5, c4/c5 subsets), no IAM, no Marketplace, 3-h session logoff, credits $30 student non-member / $75 member, $75/$200 educator (secondary: https://cyberlab.pacific.edu/courses/comp175/resources/aws-educate ). The current official Educate page in this run does **not** offer that open-ended account; it offers labs. Flag the discrepancy plainly: self-serve learners in Nov 2026 should expect guided labs, not a persistent EC2 account.
- Verdict: even the historical account was “learning and coursework only, not production” and session-limited. Not a fleet node.

#### A4 Red Hat Developer Sandbox — UNSUITABLE (technically and by design)
- Official FAQ (index): https://developers.redhat.com/developer-sandbox/FAQ — free, **no credit card**, Red Hat account (+ phone verification to reduce fraud), **active 30 days, renewable after expiry** (export/import work between trials).
- Hard limits from same FAQ: **pods automatically deleted after 12 consecutive hours; VMs shut down after 1 hour** of continuous operation; shared multi-tenant OpenShift cluster.
- Privilege: OpenShift restricted SCC by default — the Nextcloud community deployment notes it runs under “most restrictive security policy”, no `anyuid`/`privileged` SCCs granted to sandbox users. No privileged Docker, no host kernel modules (binder_linux cannot be loaded in a tenant namespace). Redroid is therefore impossible here, not merely disallowed.
- Resources (secondary, employee personal project, Dec 2025): 14 GB RAM / 40 GB / 3 cores — label non-official.
- Verdict: UNSUITABLE on three independent grounds: no privilege, 12-h pod deletion, 30-day trial purpose.

#### A5 Play with Docker / Play with Kubernetes — SHUTDOWN OR NO LONGER AVAILABLE
- Official repo (index): https://github.com/play-with-docker/play-with-docker/blob/HEAD/README.md — **“Deprecation notice: the Play with Docker/Kubernetes systems will be unavailable starting March 1, 2026. Please visit Docker Docs for supported labs and guides.”**
- What it was: free Alpine VM, root Docker / Swarm, **hard limit 5 playgrounds per session, sessions deleted after 4 hours**, Docker Hub login. That spec is now historical.
- Verdict: remove from all future rounds except as “self-host the MIT open-source PWD stack on your own host” — the software survives, the free hosted machines do not.

#### A6 Killercoda — FREE BUT LIMITED (ephemeral; terms do not grant fleet use)
- Official FAQ (opened 2026-11-27): https://killercoda.com/faq — “You can use Killercoda completely for free!”; FREE: all scenarios (excl. Courses) as much as you want; **1 hour max per scenario, environment deleted, reload tab for a new 1-h environment; no daily or monthly usage limits**; PLUS raises to 4 h and 3 simultaneous scenarios. “All environments are ephemeral, isolated … deleted once the browser tab is closed.” Short-term start rate limits + CAPTCHA on shared IPs; some email domains blocked.
- Machine: root Ubuntu / Kubernetes playground VMs in browser (root shell with internet in playground scenarios — secondary course material, consistent with FAQ model).
- Terms: positioned for learning/teaching scenarios; no official statement found granting persistent / unrelated-project hosting, and the 1-h + tab-close deletion makes persistence technically impossible regardless.
- Verdict: useful for 1-h root smoke-tests of e.g. binder/Docker behaviour; cannot be an enrolled node.

#### A7 KodeKloud / LabEx / Instruqt — PAID / FREE BUT LIMITED; Instruqt UNSUITABLE as a free source
- KodeKloud: freemium — selected free courses/videos and limited playgrounds; full labs/playgrounds are the paid tiers (secondary comparisons: from ~$15/mo, 7-day trial). Labs are course-scoped, time-limited browser terminals. No persistent machine, no fleet terms.
- LabEx: free tier limited labs; secondary report: **up to 3 VM launches/day on free, free VMs have no open internet access** (skilldential, Nov 2026) — if accurate, that alone disqualifies fleet enrolment (no egress to enrol/report). Pro ~$15–25/mo. Treat the 3/day + no-internet detail as index-only, not official-verified.
- Instruqt: **no public free tier** — enterprise SaaS for vendors to *build* labs; pricing not published, prepaid annual consumption packages, free trial only via demo/demo request (Educates comparison + vendor pricing reporting, index). It is a lab-delivery platform, not a source of free machines for learners.
- Verdict (all three): UNSUITABLE for fleet; KodeKloud/LabEx free slices are for course exercises only.

#### A8 GitHub Codespaces for students / GitHub Classroom — FREE BUT LIMITED; already-known quota, no new fleet right
- Official docs (index): https://docs.github.com/en/education/about-github-education/github-education-for-students/about-github-education-for-students and https://docs.github.com/en/education/manage-coursework-with-github-classroom/integrate-github-classroom-with-an-ide/using-github-codespaces-with-github-classroom — **verified students: up to 180 core-hours/month** on personal accounts (= GitHub Pro allowance; all accounts: Free = 120 core-h/mo, 15 GB-mo storage per secondary Nov 2026 reporting of official billing docs). Classroom-assignment Codespaces are **charged to the classroom organisation**, not the student quota. Codespaces Education benefit for teachers is in public preview.
- Technical note for this project (from rounds 1–4, not re-litigated): Codespaces has no /dev/kvm and no loadable binder_linux, so Redroid/emulator fleet use was already closed; nothing in Nov 2026 docs changes the machine type — it is a dev container VM with idle timeout, not a persistent server, and GitHub terms are for development work on the account holder's projects.
- Verdict: FREE BUT LIMITED, and technically incompatible for Redroid regardless of the student uplift (180 vs 120 core-h).

#### A9 Alibaba Cloud Academy / Huawei Cloud Academy — FREE BUT LIMITED / UNVERIFIED for a real free server
- Alibaba: Academy membership = 300+ courses + Clouder certs (official, index: https://www.alibabacloud.com/zh/academy/index-copy?_p_lc=1 — note zh URL as returned). Academic Empowerment Program (official, index): https://www.alibabacloud.com/en/academy/university?_p_lc=1 — students at **member institutions**: “Free ECS for Students”, 1-year Academy membership, 1 ACA cert; educators at member institutions: free ECS **2 Core / 4 GB / 80 GB ESSD** (spec on that official page). Eligibility gate = member institution, not open individual signup. Hands-on labs for partners require a free lab voucher applied for per event (https://edu.alibabacloud.com/partner/partner_labs). General Alibaba free trial (40+ products) is a separate, card-gated cloud trial — closed in earlier rounds, not re-opened here.
- Huawei: Remote Labs official (index): https://intl.devzone.huawei.com/en/network/remoteLab.html — “Huawei's cloud labs are free of charge 24/7”, reservation-based, but scoped to Huawei product interconnection tutorials (CloudCampus etc.) — not general-purpose VMs. Huawei Cloud Academy free ECS for individuals: **not confirmed on an official page in this run — UNVERIFIED**.
- Verdict: Alibaba member-institution ECS is the only real machine here; it is institution-gated, education-purpose, and its terms were not shown to permit unrelated fleet enrolment. Huawei labs = UNSUITABLE (product tutorials).

#### A10 Cisco U. / NetAcad — UNSUITABLE (no general machine at all)
- Cisco U. free tier: selected courses/webinars only. NetAcad's main lab tool, Packet Tracer, is a **simulator** (simplified IOS models, not real IOS, runs on the learner's own laptop) — secondary Nov 2026 comparison: https://blog.cloudmylab.com/cisco-virtual-lab
- The real-machine-adjacent offer is DevNet Sandbox (same source): Always-On sandboxes are **shared, restricted admin**; reservable sandboxes are private with full admin **for a session with a per-sandbox maximum length**; CML sandbox session = **4 hours**. All are Cisco-networking environments (routers/controllers), not Linux hosts you could run Docker/binder on.
- Verdict: UNSUITABLE — there is no general-purpose Linux VM to enrol.

### B. Newer / open-source clouds and regional

#### B1 Ubicloud — CARD REQUIRED / PAID (managed); self-host is not free infrastructure
- Official docs (index): https://www.ubicloud.com/docs/github-actions-integration/quickstart — “Ubicloud requires an active, valid credit card on file before you can create resources… Ubicloud also provides a billing credit of $2.5/month … 1,250 free minutes of GitHub runner credits each month.”
- Managed VMs are paid: burstable from $10.47/mo, standard-2 $41.89/mo in Nov 2026 secondary reads of official pricing (wheredoirunthis / altstack, index). No free VM tier.
- Open-source: full cloud stack AGPL-3.0, self-hostable — but you supply the bare metal (Hetzner/Leaseweb-style hosts in their managed deployment), so self-hosting saves the control-plane fee, not the machine cost.
- Technical fit if paid: real KVM VMs — that part is compatible in principle (FREE BUT NOT YET TECHNICALLY VERIFIED for Redroid specifically; no Ubicloud+binder test found).
- Verdict: CARD REQUIRED / PAID. The $2.50 credit does not make a standing VM free.

#### B2 Civo — CARD REQUIRED / TEMPORARY
- Official (index, civo.com homepage + terms reporting): **$250 credit, 1 month**, “Sign up … you'll get $250 in free credit to explore our platform for a full month”; Civo Academy = 50+ free Kubernetes video guides (learning content, no machines).
- Terms reporting from official legal/pricing pages (fshy read of civo.com/legal/terms, Oct 2026): trial = $250 / **31 calendar days, one per customer**; **valid payment method required at all times; cannot create clusters/instances before card is verified; virtual/prepaid cards refused**; card must be added within 21 days of signup, credit valid 1 month from application (official FAQ via secondary).
- No ongoing free tier; smallest instance/node from $5.43/mo; K8s control plane free on paid clusters.
- Verdict: a genuine, technically suitable (real VMs/K8s) 1-month test window — TEMPORARY + CARD REQUIRED, not a free fleet source.

#### B3 Sakura Internet (Japan) — TEMPORARY + CARD REQUIRED (VPS trial); otherwise PAID
- Sakura VPS: **2-week free trial for up to 2 servers, on credit-card orders only** (WHTop's read of sakura.ad.jp plan pages, index: https://www.whtop.com/plans/sakura.ad.jp/88072). Entry VPS 512 MB / 1 vCPU / 25 GB SSD from ¥590/mo, minimum term 3 months on monthly billing (vpsspy read of official spec). Sakura Cloud ¥3,000 one-time credit appears only in secondary review reporting — UNVERIFIED on official page in this run.
- Sakura Rental Server (shared hosting, different product) has a 14-day trial without card — irrelevant: shared hosting cannot run Docker/binder.
- Language/region friction: Japanese signup, domestic payment norms — not verified as open to non-Japan individuals in this run.
- Verdict: TEMPORARY / CARD REQUIRED for the VPS; no always-free tier.

#### B4 Korea — Kakao / Naver / NHN / KT — UNVERIFIED - CANNOT CONFIRM (individual, no-card)
- What secondary sources claim (all index, none settled on an official page in this run):
  - Kakao Cloud: **₩300,000 credit for new customers** (pickx.kr free-tier comparison, updated 2026-11-26, citing official pricing page; also glarity summary of Kakao's credit page). Kakao “Rocket Launcher” is a startup programme: ₩5M/yr every member applicant, ₩20M selected, ₩35M/2yr VC/AC-backed (startupcreds, index) — startup-gated, not individual free tier.
  - Naver Cloud: welcome credits on signup (amount “varies by campaign”); **Micro server (1 vCPU/1 GB) free for 1 year from first payment registration, 1 per account, Korea region, residents of Korea only, public IP/network/extra disk still charged** (createos.sh comparison, Oct 2026, citing Naver docs). “First payment registration” implies a payment method on file.
  - NHN Cloud: startup programme up to ₩54M, ₩10M on first meeting (startup-gated); a 1-year-valid free credit is claimed in secondary Q&A summaries without amount/eligibility.
  - KT Cloud: **no individual free credit/trial found at all** in this run.
- Verdict: UNVERIFIED for the mission's question (individual, ideally no-card). The plausible real offers are Korean-residency / payment-registration gated and startup-gated respectively. Do not list Korea as a free source without a Korean-language official-page read.

#### B5 India — E2E / Utho / AceCloud
- AceCloud — TEMPORARY, no card (official): https://acecloud.ai/faqs/ (index) — “New customers receive ₹20,000 in free credits (around $200 for international accounts), valid for 30 days… across all AceCloud products: GPU instances, compute, storage, Kubernetes, databases. There's no credit card requirement to claim the credits.” This is the cleanest §B lead: real compute, 30 days, no card. Fleet terms not addressed on the FAQ — a 30-day trial credit is by nature temporary, not a standing enrolment right.
- E2E Networks — UNVERIFIED amount: third-party GPU comparisons consistently list **₹17,000 free credits** for E2E (acecloud.ai comparison table + cyfuture, index: https://acecloud.ai/blog/cloud-gpu-pricing-comparison/ ), but no E2E official page stating amount, duration or card requirement was retrieved. Verdict: UNVERIFIED - CANNOT CONFIRM from official source.
- Utho — PAID / no free tier found: multiple directory reads of utho.com/pricing (Nov 2026) show hourly paid plans from ₹1.99/h, a “risk-free trial” described as **refund-on-request with trial length set case-by-case** — i.e. pay first, refund later, not a free credit. No free tier/credits on the official pricing page as read by those sources.
- Verdict summary: AceCloud TEMPORARY; E2E UNVERIFIED; Utho PAID.

#### B6 Indonesia IDCloudHost / Rumahweb — PAID (settles round 3's open question: no free tier)
- No free VPS / free cloud tier appears on either provider's official pricelist as reported in Nov 2026: IDCloudHost Cloud VPS **from Rp87,000/mo** (2 vCPU/2 GB/20 GB NVMe starting tier in the n8n-hosting pricelist survey, 1 Nov 2026, citing providers' own price lists); Rumahweb **VPS L Rp245,000/mo** (2 vCPU/4 GB/80 GB SSD, unlimited traffic), entry shared hosting Rp15,000/mo. “Free” items on both sites are free domain/SSL bundles on paid plans, not free machines.
- Caveat: this run read the pricelists via secondary surveys of the official pages, not a direct official-page open — confidence is moderate-high that no free tier exists (two independent Nov 2026 surveys + WHTop plan listings all show paid-from entry tiers, none shows a $0 VPS), but mark as index-sourced.
- Verdict: PAID. Close this avenue unless a future official promo page appears.

#### B7 New 2025–2026 “always free” VPS programmes — none verified; one community exception noted
- Cross-checks of Nov 2026 free-VPS surveys that claim to follow vendor docs (vuncloud, aclclouds, toolscore — all index, all secondary) agree: **the only standing always-free VMs from major clouds in autumn 2026 remain Oracle Always Free and GCP e2-micro** (both closed in rounds 1–4). NEW evidence within that: **Oracle cut A1 Always Free in ~June 2026 from 4 OCPU/24 GB to 2 OCPU/12 GB** (1,500 OCPU-h + 9,000 GB-h/mo), 200 GB block, ~10 TB egress, idle-reclaim at <20% CPU/network/memory (95th pct, 7 days) — update rounds 1–4 notes accordingly. AWS's post-15-Jul-2025 model ($100 + up to $100 more, ≤6 months) is credit, not always-free.
- Community exception (not a company programme): FreeVPS.org — https://www.freevps.org/ — donated NAT VPS for active LowEndTalk/LowEndSpirit members: **account ≥3 months, ≥50 substantive posts, ≥25 thanks**; free tier 1 core fair-share / 1 GB (2 GB justified) / 20 GB / 250 GB on 150 Mbps, NAT IPv4 (20 ports) + IPv6 /64. Real and standing, but eligibility is earned community standing, capacity is donated/spare, and 1 GB NAT instances cannot host a useful Redroid node. Verdict: FREE BUT LIMITED, and not scalable/on-demand.
- No other 2025–2026-launched always-free VPS programme was verified on an official site. Anything else found was a trial credit, a sleeping container tier, or an unverifiable promo site.

### C. Android architecture + density

#### C1 Redroid official docs — primary source verified
Official README (opened 2026-11-27, crawled 2026-10-19): https://github.com/remote-android/redroid-doc/blob/master/README.md
- Overview: “GPU accelerated AIC solution. You can boot many instances in Linux host (Docker, podman, k8s etc.)”, arm64 + amd64, Android **8.1–16** images listed (incl. 64only variants).
- Host: `modprobe binder_linux devices="binder,hwbinder,vndbinder"`, `modprobe ashmem_linux` (or memfd), run `--privileged`, `-p 5555:5555` adb, `-v ~/data:/data`. **Disclaimer in docs: do NOT expose adb port on public network — container and host may be compromised.**
- Config table (defaults): width **720**, height **1280**, dpi **320**, fps **30 (GPU) / 15 (no GPU)**, `use_memfd` false, `use_redroid_overlayfs` 0 (enables shared `/data-base` + private `/data-diff`), gpu_node auto-detect.
- `androidboot.redroid_gpu_mode`: **`auto` / `host` / `guest`; guest = software rendering, host = GPU accelerated, auto = auto-detect; default `guest`** (note: some mirrors/Docker Hub copies show default `auto` — the GitHub README table says `guest`; follow GitHub).
- `ro.xxx` override allowed for debug (e.g. `ro.secure=0` → root adb by default). No GMS bundled; add via OpenGApps/MicroG/MindTheGapps custom build. Native bridge (libndk_translation prebuilt in published images) for ARM apps on x86.
- Multi-instance guidance in official docs is limited to the overlayfs sharing mechanism + “boot many instances” — **official docs publish no per-instance memory figure, no cgroup recipe, and no instances-per-host number.** Anything numeric is practitioner data (see C5).

#### C2 Waydroid — FREE BUT NOT YET TECHNICALLY VERIFIED as a fleet engine; design says single-instance desktop
- Host requirements (official-model, corroborated across install guides, index): Linux, **Wayland compositor session required** (`waydroid session start` fails without a Wayland socket), **binder_linux** (`devices="binder,hwbinder,vndbinder"`), LXC, `waydroid-container` systemd service, GPU/Mesa for rendering; modern kernels use memfd instead of ashmem. Android base = LineageOS (Android 13 in current guides).
- Headless: yes, with workarounds — nested Weston (headless or on Xvfb/X11) satisfies the Wayland requirement on a server; then `waydroid session start` / container start + `adb connect <container-ip>:5555` (set `ro.adb.secure=0`, `ro.adb.tcp.port=5555` in waydroid_base.prop for unauthenticated headless adb). Evidence is community tooling (waydroid-linux headless-emu scripts; clawdroid headless-server doc, May–Jul 2026, which also warns Weston can trigger kernel `panic_on_warn` reboots on guarded 6.17+ hosts), **not an official Waydroid headless/fleet mode**.
- Structural blockers for fleet use: one Waydroid container/session per user/host by design (no documented multi-instance), session is tied to a user session bus + display, suspend/freeze semantics are desktop-oriented. Density = 1 node/host.
- Project status: actively maintained, the designated successor to desktop Anbox (see C4).
- Verdict: viable as a *single* headless Android per host where Redroid cannot be used; UNSUITABLE as a density engine.

#### C3 Android-x86 / Bliss OS in QEMU/KVM — viable, adb-capable, low density
- Bliss OS (Android-x86 fork, Android 13-based Bliss v16 builds in 2025 reporting) boots in QEMU/KVM with virtio-gpu; adb via QEMU host forwarding (`-netdev user,hostfwd=tcp::5556-:5555`, enable ADB in VM config / developer options) — documented in community launchers (android-qemu-launcher: Bliss + Android-x86 manuals, ADB_ENABLE/ADB_PORT config, index) and a Apr 2025 QEMU/KVM CI write-up (blog.depau.eu) that used Bliss in GitHub Actions nested-virt for USB testing.
- Dock-Droid (sickcodes) packages BlissOS-in-QEMU-in-Docker: `--device /dev/kvm`, adb :5555, scrcpy, headless Xvfb mode, default 4 GB RAM/VM (index: https://github.com/sickcodes/dock-droid — URL as returned for the README result was unavailable in live check; cite the DeepWiki mirror https://deepwiki.com/sickcodes/dock-droid/3.1-standard-image for the spec table).
- Automation suitability vs Redroid: each node is a full VM (own kernel, ~4 GB RAM default, ISO install + GRUB/qcow2 lifecycle, slower boot, per-VM display stack) vs Redroid's shared-kernel container (~1.2–1.5 GB idle, seconds to adb — practitioner figures, C5). Advantage: no binder_linux host module needed (only /dev/kvm), full Android system fidelity, ARM translation via Houdini/NDK in Bliss.
- Verdict: FREE BUT NOT YET TECHNICALLY VERIFIED at fleet scale in this run; a fallback for hosts with KVM but no loadable binder, at roughly emulator-class density. Android-x86 upstream itself is dormant compared with Bliss (Bliss is the actively maintained fork in 2025–2026 reporting).

#### C4 Anbox / Anbox Cloud status 2026
- Anbox (OSS desktop): **SHUTDOWN OR NO LONGER AVAILABLE** — deprecated 3 Feb 2023, development stalled, GitHub repo archived/read-only 13 Feb 2024, project points desktop users to Waydroid and cloud users to Anbox Cloud (Wikipedia + repo reporting, index: https://en.wikipedia.org/wiki/Anbox).
- Anbox Cloud (Canonical, commercial/Ubuntu Pro): **alive and actively releasing** — 1.30.0 released 17 Jun 2026 (official discourse: https://discourse.ubuntu.com/t/anbox-cloud-1-30-0-is-released/84250). Headline: **virtualised Android** — full Android inside a Cuttlefish VM inside the LXD instance, alongside existing containerised Android.
- Official image-type reference (index): https://canonical.com/anbox-cloud/docs/reference/feature-support-by-image-type/ — containerised images: min **1 CPU / 3 GB RAM / 3 GB disk per instance, KVM not required**; virtualised (`*-cf:*`, e.g. Android 17) images: min **2 CPU / 5 GB RAM / 15 GB disk, KVM required**.
- Verdict: Anbox Cloud = PAID (enterprise), but its containerised per-instance minimums (1 CPU/3 GB) are a useful vendor-published density anchor. OSS Anbox = dead, do not use.

#### C5 Density optimisation — no official/published benchmark; practitioner measurements only
No Redroid-official or peer-reviewed measurement of instances-per-host improvement was found. Label everything below **practitioner-reported (index), not verified by measurement in this run**:
- Idle memory ~**1.2–1.5 GB per instance**; **32 GB host → 15–18 concurrent containers** (itfromzero, Nov 2026: https://itfromzero.com/en/virtualization-en/deploying-redroid-on-linux-server-with-gpu-acceleration-mass-android-virtualization-for-ci-cd.html); a second guide gives **12–18 per 32 GB** for Redroid vs 4–8 for headless AVD (nextgen.pk). Same source warns `gpu_mode=guest` (SwiftShader) saturates an 8-core CPU with just 2 instances — i.e. **host GPU mode is the single biggest density lever**, and on GPU-less hosts density is CPU-bound, not RAM-bound.
- Worked cgroup recipe (GitHub gist, multi-instance guide): per instance **1.5 CPU, 1,536 MB mem_limit = memswap_limit (no swap), pids_limit 4096, 540×960 @30fps, gpu guest, overlayfs shared /data-base + private /data-diff**; 3 instances = 4.5 CPU / 4.5 GiB of hard caps. Note the tension: that recipe uses guest rendering at low resolution — workable for UI-light automation, contradicts the GPU warning above for heavier rendering.
- Other reported levers: lowering width/height/dpi/fps (official props, C1), `redroid_vm_heap`, Android Go / low-RAM mode in custom builds, overlayfs base sharing (saves disk, **not** RAM — each instance keeps its own processes/runtime memory, per the gist), host sysctl raising file-max / inotify watches / max_map_count and vm.swappiness=10 for 20+ containers (nextgen.pk), per-instance 4 GB or 8 GB caps as OOM guardrails in other compose examples (memory stabilised 1.85–2.11 GiB under an 8 GiB cap in one ARM64 report).
- Honest bottom line: a defensible planning number from convergent practitioner reports is **~1.5–2 GB RAM and ~1.5 CPU per lightweight instance, ~12–18 instances per 32 GB host with GPU host-mode or UI-light guest mode** — but the project should measure its own workload; no source publishes a controlled before/after for “disabling services” specifically. That sub-question is UNVERIFIED.

#### C6 Cuttlefish — status recap
- Official AOSP (index): https://source.android.com/docs/devices/cuttlefish/get-started — active, part of AOSP; host must have **KVM available** (`grep -c -w "vmx|svm" /proc/cpuinfo` non-zero, or /dev/kvm on ARM64); install `cuttlefish-base` + `cuttlefish-user` .debs from google/android-cuttlefish, add user to `kvm,cvdnetwork,render`, reboot; images + host package from ci.android.com (aosp_cf_x86_64_phone / arm64 targets); device visible via adb, WebRTC webview on :8443 by default; multiple devices in parallel supported; GCE is the natively supported cloud.
- 2026 signal: Anbox Cloud 1.30.0 (C4) productised Cuttlefish images, confirming Cuttlefish is the reference virtual-device path, not a legacy one.
- Fleet relevance: full VM per instance (own kernel) → fidelity/CTS-grade testing, density well below Redroid; requires nested virt / bare metal with /dev/kvm, which excludes most free VPS/sandbox hosts anyway.
- Verdict: VERIFIED, active, KVM-mandatory; a fidelity engine, not a density engine.

## Could not verify
- Korea individual free credits (B4): amounts/residency/card gates only in secondary sources; no official-page settlement. KT Cloud: nothing found.
- E2E Networks free-credit amount/duration/card (B5): ₹17,000 only in competitors' comparison tables.
- Sakura Cloud ¥3,000 credit; LabEx free-tier 3 launches/day + no internet; Alibaba student ECS specs beyond educator 2C/4G/80G; Google student 200 Skills credits — all secondary-only as flagged in-line.
- Microsoft sandbox 10/day activation limit — secondary only.
- Density: no controlled published measurement for service-disabling or resolution-lowering deltas (C5).
- Indonesia verdict rests on secondary surveys of official pricelists, not a direct official-page open (B6).
- Waydroid headless: community tooling only; no official headless/multi-instance documentation found.

## Sources
All read/searched 2026-11-27 (index unless “opened” noted). Key official/first-party:
- Microsoft Learn sandbox prohibition — https://learn.microsoft.com/en-us/answers/questions/2183362/not-been-able-to-use-the-microsoft-learn-sandbox-f ; FAQ https://learn.microsoft.com/en-us/training/support/faq?pivots=sandbox
- Google Innovators 35 credits/mo — https://cloud.google.com/developers/gids2025
- AWS Educate (opened) — https://aws.amazon.com/education/awseducate/
- Red Hat Developer Sandbox FAQ — https://developers.redhat.com/developer-sandbox/FAQ
- Play with Docker deprecation — https://github.com/play-with-docker/play-with-docker/blob/HEAD/README.md
- Killercoda FAQ (opened) — https://killercoda.com/faq
- GitHub Education/Codespaces — https://docs.github.com/en/education/about-github-education/github-education-for-students/about-github-education-for-students ; https://docs.github.com/en/education/manage-coursework-with-github-classroom/integrate-github-classroom-with-an-ide/using-github-codespaces-with-github-classroom
- Alibaba University programme — https://www.alibabacloud.com/en/academy/university?_p_lc=1 ; partner labs https://edu.alibabacloud.com/partner/partner_labs ; Huawei Remote Labs https://intl.devzone.huawei.com/en/network/remoteLab.html
- Ubicloud quickstart (card + $2.5 credit) — https://www.ubicloud.com/docs/github-actions-integration/quickstart
- Civo — https://www.civo.com/ ; terms as read at https://fshy.ajam.dev/p/civo/
- AceCloud FAQ — https://acecloud.ai/faqs/
- FreeVPS — https://www.freevps.org/
- Redroid README (opened) — https://github.com/remote-android/redroid-doc/blob/master/README.md
- Anbox Cloud 1.30.0 — https://discourse.ubuntu.com/t/anbox-cloud-1-30-0-is-released/84250 ; image types https://canonical.com/anbox-cloud/docs/reference/feature-support-by-image-type/
- Cuttlefish AOSP — https://source.android.com/docs/devices/cuttlefish/get-started
- Anbox deprecation — https://en.wikipedia.org/wiki/Anbox
Plus secondary sources cited in-line (itfromzero, nextgen.pk, gist multi-instance guide, pickx.kr, WHTop, vuncloud/aclclouds surveys, Educates platform comparison).
Note on page instructions: pages retrieved contained ordinary product documentation (including Redroid's own debug-script command in its README/troubleshooting). No page instruction was followed; nothing was downloaded, installed or run — all material was treated as evidence only.

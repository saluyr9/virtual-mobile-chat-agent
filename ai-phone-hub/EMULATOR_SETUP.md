# Real virtual Android devices (PROVIDER=emulator)

> **STATUS — READ FIRST.** `emulator-provider.mjs` creates, boots, stops, restarts and deletes **genuine Android Emulator (AVD) devices**. It has **never booted a real Android system**. The machine it was developed on has no hardware virtualization (`/dev/kvm` missing, no VT-x/AMD-V flags), no Android SDK and no network, so it was tested only against a **fake toolchain** (`test-support/fake-emulator-host.mjs`, a test double that is not Android). Run `npm run test:real-emulator` on a compatible host; until that passes, boot, shutdown, restart and storage isolation are **unverified**.

## 1. Does your host support it?
```
npm run emulator:doctor        # exit 0 = ready; every FAIL line prints the exact fix
```
Requirements (the doctor checks all of them):

| Need | Detail |
|---|---|
| CPU virtualization | VT-x / AMD-V enabled in firmware. Linux: `/dev/kvm` readable+writable by the user running the Hub. macOS: Hypervisor.framework. Windows: not supported/tested here. Without acceleration the emulator is unusably slow, so the provider refuses to claim readiness. |
| Where it can run | Bare metal, or a VM that exposes nested virtualization (e.g. GCP with nested virtualization enabled, AWS `.metal` instances, Azure Dv3/Ev3-series). Ordinary shared containers/VMs usually do **not** expose `/dev/kvm`. Check your provider's documentation. |
| Architecture | Image ABI must equal the host CPU: `x86_64` on Intel/AMD, `arm64-v8a` on Apple silicon / arm64 Linux. Cross-architecture emulation is not supported. |
| Memory / CPU / disk | about 2 GB RAM + headroom and 2 cores per running device (`EMULATOR_RAM_MB`, `EMULATOR_CORES`); 8 GB+ free disk under `EMULATOR_HOME` per device. The Hub refuses to start more devices than `EMULATOR_MAX_RUNNING` (default derived from CPUs/RAM). |
| Software | Java 17+ (for `avdmanager`), Node 22+, Android SDK: `platform-tools`, `emulator`, `cmdline-tools`, one system image. |

## 2. Install the SDK
**Automated (compatible host only):** `bash scripts/setup-emulator-host.sh --check` verifies the host; `bash scripts/setup-emulator-host.sh --accept-licenses` installs the command-line tools, platform-tools, emulator and a system image for your CPU, writes `$ANDROID_SDK_ROOT/aph-env.sh`, then runs the doctor. It refuses on a host without hardware virtualization and never installs unless you pass `--accept-licenses` yourself. Its safety checks are tested; **a successful install has never been run** (the development host has no network and no virtualization). Manual steps, if you prefer (Linux example):
```
sudo apt install -y openjdk-17-jdk qemu-kvm unzip
sudo usermod -aG kvm $USER            # then log out and back in
mkdir -p ~/android-sdk/cmdline-tools && cd ~/android-sdk/cmdline-tools
#   download "Command line tools only" for Linux from https://developer.android.com/studio#command-line-tools-only
unzip commandlinetools-linux-*_latest.zip && mv cmdline-tools latest
export ANDROID_SDK_ROOT=$HOME/android-sdk
export PATH=$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$PATH
sdkmanager --licenses
sdkmanager "platform-tools" "emulator" "system-images;android-34;google_apis;x86_64"   # arm64 hosts: ...;arm64-v8a
```
`google_apis` images are used by default (no Play Store, adb root-less but fully scriptable). Change with `EMULATOR_SYSTEM_IMAGE`.

## 3. Prove it on real hardware
```
ANDROID_SDK_ROOT=$HOME/android-sdk npm run test:real-emulator
```
Boots two real emulators and checks: unique identities and AVD directories; real `sys.boot_completed`, API level, ABI and a PNG screenshot; **different `android_id` per device**; a marker file written on device A survives stop → start → restart, is invisible on device B, and disappears only on A after reset; the emulator process really exits and adb stops listing it; delete removes the AVD (`emulator -list-avds`); and a Hub end-to-end create → start → stop → delete. Expect 10–30 minutes. It cleans up after itself. Without a ready host every test is reported **skipped with the reason**, never passed.

## 4. Run the Hub on real devices
```
PROVIDER=emulator ANDROID_SDK_ROOT=$HOME/android-sdk EMULATOR_HOME=/var/lib/aiphonehub/emulators \
NODE_ENV=production HUB_SECRET_KEY=<32+ chars> node server.mjs
```
Creating a phone returns at once as **Creating** and becomes **Stopped** only after `avdmanager` has created the device. **Start** returns **Starting** and becomes **Running** only when Android is really ready; the page updates live. A boot that crashes or never completes becomes **Failed** with the emulator's own output; a Failed phone can be started again. **Stop** during a boot cancels it. The Hub log line `provider health:` and the banner show the host check.

## 5. What it does (so you can verify each step)
- **Identity.** Phone id → AVD name `aph-<20 hex>`. Unique, persisted in `<EMULATOR_HOME>/devices/<name>/identity.json`, identical across Hub restarts.
- **Storage.** One AVD per phone under `<EMULATOR_HOME>/avd/<name>.avd` (a private `ANDROID_AVD_HOME`, never `~/.android`). Its own `userdata-qemu.img` holds that device's Android data. No snapshots (`-no-snapshot`), so data persists in the real image across stop/start. Back up `EMULATOR_HOME` together with the Hub database; it **is** the phones' data. Stop devices first.
- **Readiness.** `running` requires: emulator process alive **and** adb state `device` **and** `sys.boot_completed=1` **and** `init.svc.bootanim=stopped` **and** `pm path android` answering. The adb serial (`emulator-<port>`) is re-discovered and verified with `adb emu avd name` on every check, so a port belonging to another AVD is never mistaken for this device.
- **Shutdown.** `adb emu kill`; only if the process refuses: SIGTERM then SIGKILL, and only when `ps` proves the pid is *our* emulator (a recycled pid is never signalled). If it cannot be stopped it is reported, and delete keeps the files and retries later.
- **Restart/recovery.** Emulators are detached processes: they survive a Hub restart. On startup, phones caught in creating/starting/stopping are resolved from what the provider actually reports (a boot in progress is resumed, not restarted).
- **Reset.** Stops the device and applies the official `-wipe-data` flag once at the next start.
- **Delete.** Stops it, runs `avdmanager delete avd`, then verifies every file is gone.
- **Capacity.** Ports 5554–5584 (even numbers); the number of concurrently running emulators is capped.

## 6. Assumptions to verify on the first real run
These follow the documented tool behaviour but were never executed. If one is wrong the symptom is listed.
1. `emulator -accel-check` exits 0 when acceleration is usable. *(Symptom: doctor reports acceleration FAIL on a good host.)*
2. `adb -s emulator-N emu avd name` prints the AVD name on its first line. *(Symptom: devices stuck in Starting with "adb port belongs to another device".)*
3. The `emulator` process id we record stays alive and its command line contains `-avd <name>` (the launcher execs QEMU). *(Symptom: a running emulator reported Failed "exited unexpectedly" — the pid handling would need to follow the QEMU child.)*
4. `avdmanager create avd` accepts `no` on stdin for the hardware-profile question and honours `ANDROID_AVD_HOME`. *(Symptom: creation hangs or the AVD lands in `~/.android/avd`.)*
5. `adb shell` propagates the remote exit status (adb ≥ 1.0.36) — the real test relies on it.
6. `-no-window -gpu swiftshader_indirect` boots headless on your host. If not, try `EMULATOR_GPU=host` or `EMULATOR_HEADLESS=0`.

## 7. Troubleshooting
| Symptom | Likely cause / action |
|---|---|
| Phone Failed: "did not become ready within …s" | Cold boots take minutes; raise `EMULATOR_BOOT_TIMEOUT_MS`; check acceleration with the doctor; read the log tail in the failure reason (`<EMULATOR_HOME>/devices/<name>/emulator.log`). |
| Failed: "exited before Android finished booting: …" | The text after the colon is the emulator's own output (missing image, GPU, memory, port clash). |
| Failed: "Host capacity reached" | Too many running devices for `EMULATOR_MAX_RUNNING`; stop one or add CPU/RAM. |
| "Could not create the virtual device: … Package path is not valid" | The system image is not installed: `sdkmanager "<image>"`. |
| Creation fails with "avdmanager not found" | `ANDROID_SDK_ROOT` wrong or `cmdline-tools;latest` missing. |

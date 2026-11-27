# FREE VIRTUAL MASTER — INSTALLATION GUIDE

This standalone package deploys a genuine **Android 13/14 AOSP Cloud Phone** (via Redroid) with low-latency streaming and persistent storage on any compatible Linux host (Ubuntu 22.04/24.04 LTS, Debian 12, Oracle Cloud A1 ARM64, or homelab PC).

---

## Quick Mobile-Friendly Setup (1 Command)

If you are using an Android phone SSH app (e.g. **Termux**, **JuiceSSH**, or your cloud provider's web console), run:

```bash
sudo ./deploy-redroid.sh
```

### What this script does automatically:
1. Runs `./requirements-check.sh` to verify kernel version, CPU architecture, RAM, and binder support.
2. Loads Android IPC kernel modules (`binder_linux` and `ashmem_linux` / `binderfs`).
3. Installs Docker and ADB if not present.
4. Initializes persistent storage partition at `/var/data/virtual_master_android`.
5. Pulls the official Redroid AOSP image (`redroid/redroid:13.0.0-latest`).
6. Starts the container with GPU acceleration and health checks.
7. Polls ADB until `sys.boot_completed === '1'`.
8. Starts the secure outbound pairing agent.

---

## Verification & Status

To verify your Android system is online and ready:
```bash
./android-health-check.sh
```

To view Android system properties (model, OS, resolution, display density):
```bash
./android-info.sh
```

To view live system logs and Android logcat:
```bash
./logs.sh
```

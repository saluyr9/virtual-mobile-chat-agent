# FREE VIRTUAL MASTER — REDROID LINUX RUNNER PACKAGE

**High-Performance Genuine Android Cloud Phone Deployment Package**

This standalone runner package deploys a real Android 13/14 AOSP operating system using Redroid on any Linux host.

---

## Package File Inventory

| Script / File | Description |
| :--- | :--- |
| `deploy-redroid.sh` | Main 1-click installer: kernel modules, Docker, Redroid container, boot verification, and agent startup. |
| `requirements-check.sh` | Comprehensive pre-flight checker (Kernel, Binder IPC, CPU, RAM, Disk, Docker). |
| `android-health-check.sh` | 9-stage status verification tool (reports exact state from `SERVER_OFFLINE` to `ANDROID_ONLINE`). |
| `start-android.sh` | Starts the Android container and outbound agent. |
| `stop-android.sh` | Gracefully shuts down Android and agent. |
| `restart-android.sh` | Restarts the Android instance and waits for boot completion. |
| `adb-status.sh` | Checks local ADB daemon and attached devices. |
| `android-info.sh` | Dumps Android model, OS version, resolution, packages, and storage usage. |
| `backup-android.sh` | Creates a compressed archive snapshot of `/var/data/virtual_master_android`. |
| `restore-android.sh` | Restores Android storage from a backup archive. |
| `update-redroid.sh` | Updates Redroid image while preserving all user data in `/data`. |
| `logs.sh` | Live interactive logcat and Docker container viewer. |
| `firewall-setup.sh` | Manages UFW/iptables rules (explains 0-open-port agent mode vs direct IP). |
| `secure-connection-setup.sh` | Interactive pairing wizard with the FREE VIRTUAL MASTER web controller. |
| `agent.js` | Zero-dependency Node.js outbound agent connecting over WebSocket. |
| `docker-compose.yml` | Turnkey Docker Compose orchestration for Redroid + Agent. |
| `Dockerfile` | Builds the containerized agent image. |
| `config/redroid.conf` | Android resolution, DPI, image, and resource configuration. |
| `config/security.conf` | Security policies and input event rate limits. |
| `data/README.md` | Guide to persistent Android data partition `/data`. |
| `logs/README.md` | Log structure instructions. |
| `INSTALL.md` | Step-by-step installation instructions for mobile users. |
| `UNINSTALL.md` | Clean uninstallation procedure. |

---

## 3 Quick Commands to Run on Your Linux Host

```bash
# 1. Check host compatibility
./requirements-check.sh

# 2. Deploy Redroid & start Android
sudo ./deploy-redroid.sh

# 3. Check Android readiness
./android-health-check.sh
```

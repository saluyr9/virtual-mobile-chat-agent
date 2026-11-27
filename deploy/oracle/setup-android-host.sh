#!/usr/bin/env bash
# setup-android-host.sh — prepare an Oracle Cloud Ubuntu 24.04 ARM64 instance
# (Always Free VM.Standard.A1.Flex) as an Android host for the AI Phone Hub's
# Oracle provider (ai-phone-hub/oci-provider.mjs).
#
# Run ON THE OCI HOST as root:   sudo bash setup-android-host.sh
#
# What it does:
#   1. Verifies ARM64 + Ubuntu.
#   2. Installs Docker and adb (adb is only used for the local smoke test).
#   3. Loads the binder_linux kernel module Redroid requires (installing
#      linux-modules-extra for the running kernel if needed) and persists it.
#   4. Configures Docker to ALSO listen on tcp://127.0.0.1:2375 — loopback
#      only. The hub reaches it through an SSH tunnel; it is never public.
#   5. Pulls the Redroid Android 13 64-bit-only image for ARM64 (server
#      kernels may lack 32-bit compat, and A1 is arm64-only in practice).
#   6. Smoke-tests one real Redroid container end to end (boot + adb), then
#      removes it. The hub creates the real devices afterwards.
#
# Security: nothing new is exposed publicly. Keep the OCI security list at
# "22/tcp from your hub's IP only" — ADB (5555+) and Docker (2375) must stay
# on loopback and are reached by the hub over SSH tunnels.
set -eu

IMAGE="${REDROID_IMAGE:-redroid/redroid:13.0.0_64only-latest}"

echo "== 1. Platform check =="
[ "$(uname -m)" = "aarch64" ] || { echo "FAIL: this script targets ARM64 (aarch64); host is $(uname -m)"; exit 1; }
. /etc/os-release
echo "OS: $PRETTY_NAME, kernel $(uname -r)"

echo "== 2. Packages: docker + adb =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io android-tools-adb curl >/dev/null
systemctl enable --now docker

echo "== 3. binder_linux kernel module (required by Redroid) =="
if ! modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null; then
  echo "binder_linux not in the running kernel — installing linux-modules-extra-$(uname -r)"
  apt-get install -y -qq "linux-modules-extra-$(uname -r)" || {
    echo "FAIL: could not install linux-modules-extra for kernel $(uname -r)."
    echo "Redroid cannot run without binder. Options: reboot into the generic Ubuntu"
    echo "kernel (GRUB) if a newer one is installed, or pick the Ubuntu (not Oracle)"
    echo "kernel image when creating the instance."
    exit 1
  }
  modprobe binder_linux devices="binder,hwbinder,vndbinder"
fi
mkdir -p /dev/binderfs
mountpoint -q /dev/binderfs || mount -t binder binder /dev/binderfs
ls /dev/binderfs/binder >/dev/null
echo "binder_linux devices=binder,hwbinder,vndbinder" > /etc/modprobe.d/binder.conf
printf 'binder_linux\n' > /etc/modules-load.d/binder.conf
grep -q binderfs /etc/fstab || echo "binder /dev/binderfs binder defaults 0 0" >> /etc/fstab
echo "binder OK: $(ls /dev/binderfs | tr '\n' ' ')"

echo "== 4. Docker loopback TCP listener (for the hub's SSH tunnel) =="
mkdir -p /etc/systemd/system/docker.service.d
cat > /etc/systemd/system/docker.service.d/override.conf <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/bin/dockerd -H fd:// -H tcp://127.0.0.1:2375 --containerd=/run/containerd/containerd.sock
EOF
systemctl daemon-reload
systemctl restart docker
for i in $(seq 1 30); do curl -sf http://127.0.0.1:2375/_ping >/dev/null && break || sleep 1; done
curl -sf http://127.0.0.1:2375/_ping >/dev/null || { echo "FAIL: Docker API not answering on 127.0.0.1:2375"; exit 1; }
echo "Docker API on 127.0.0.1:2375 OK (loopback only)"

echo "== 5. Pull Redroid image: $IMAGE =="
docker pull "$IMAGE"

echo "== 6. Smoke test: one real Redroid container =="
docker rm -f vmh-smoke >/dev/null 2>&1 || true
docker run -d --name vmh-smoke --privileged \
  -p 127.0.0.1:5555:5555 \
  -v vmh-smoke-data:/data \
  "$IMAGE" \
  androidboot.hardware=mt6885 ro.boot.hwc=drm_minigbm ro.opengles.version=196610 \
  androidboot.redroid_width=720 androidboot.redroid_height=1280 androidboot.redroid_dpi=320 \
  androidboot.use_memfd=true >/dev/null
adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true
boot=""
for i in $(seq 1 60); do
  boot="$(adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
  [ "$boot" = "1" ] && break
  sleep 3
done
if [ "$boot" = "1" ]; then
  echo "SMOKE TEST PASSED: Redroid booted on this host ($(adb -s 127.0.0.1:5555 shell getprop ro.build.version.release | tr -d '\r') / $(adb -s 127.0.0.1:5555 shell getprop ro.product.cpu.abi | tr -d '\r'))"
else
  echo "SMOKE TEST FAILED: Android did not report boot_completed within 3 minutes."
  echo "Last container log lines:"; docker logs --tail 30 vmh-smoke || true
  docker rm -f vmh-smoke >/dev/null 2>&1 || true
  exit 1
fi
adb disconnect 127.0.0.1:5555 >/dev/null 2>&1 || true
docker rm -f vmh-smoke >/dev/null
docker volume rm vmh-smoke-data >/dev/null 2>&1 || true

echo
echo "HOST READY. Resources: $(free -m | awk '/^Mem:/{print $2" MB RAM"}') / $(nproc) CPU / $(df -m --output=avail / | tail -1 | tr -d ' ') MB disk free"
echo "Point the hub at this host with PROVIDER=oracle and OCI_SSH_HOST=<this host's public IP>."

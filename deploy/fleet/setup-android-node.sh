#!/usr/bin/env bash
# setup-android-node.sh — prepare ANY Linux host you legitimately control
# (your own PC/server, a free-tier VM you obtained, a community node) as a
# Redroid execution node for the AI Phone Hub's fleet provider
# (ai-phone-hub/fleet-provider.mjs). Sibling of deploy/oracle/setup-android-host.sh,
# generalised to ARM64 and x86_64.
#
# Run ON THE NODE as root:   sudo bash setup-android-node.sh
# Optional env: NODE_ID (default: hostname), REDROID_IMAGE override,
#               TUNNEL_PORT (local port printed in the hub-side instructions)
#
# What it does:
#   1. Verifies a supported architecture (aarch64 or x86_64).
#   2. Installs Docker and adb (adb is only used for the local smoke test).
#   3. Loads the binder_linux kernel module Redroid requires (installing
#      linux-modules-extra for the running kernel if needed) and persists it.
#   4. Configures Docker to ALSO listen on tcp://127.0.0.1:2375 — loopback
#      only. The hub reaches it through an SSH tunnel; it is never public.
#   5. Pulls the Redroid Android 13 64-bit-only image (64only works on both
#      ARM64 and x86_64 hosts; on ARM64 servers it also avoids the missing
#      32-bit compat problem, and androidboot.use_memfd=true is passed
#      because kernels >= 5.18 have no ashmem).
#   6. Smoke-tests one real Redroid container end to end (boot + adb), then
#      removes it. The hub creates the real devices afterwards.
#   7. Prints the exact SSH-tunnel command and fleet_register_node call that
#      connect this node to your hub.
#
# Security: nothing new is exposed publicly. Keep this host's firewall at
# "SSH only" — ADB (5555+) and Docker (2375) must stay on loopback and are
# reached by the hub over SSH tunnels.
set -eu

ARCH="$(uname -m)"
case "$ARCH" in
  aarch64|arm64) HOST_ARCH=arm64 ;;
  x86_64|amd64)  HOST_ARCH=x86_64 ;;
  *) echo "FAIL: unsupported architecture '$ARCH' (Redroid fleet nodes need aarch64 or x86_64)"; exit 1 ;;
esac
# The 64-bit-only Android 13 image runs on both architectures.
IMAGE="${REDROID_IMAGE:-redroid/redroid:13.0.0_64only-latest}"
NODE_ID="${NODE_ID:-$(hostname | tr -cd 'A-Za-z0-9._-' | cut -c1-64)}"
[ -n "$NODE_ID" ] || NODE_ID="node-1"

echo "== 1. Platform check =="
. /etc/os-release
echo "OS: $PRETTY_NAME, kernel $(uname -r), arch $ARCH"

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
    echo "kernel (GRUB) if a newer one is installed, or use a host/kernel that ships"
    echo "binder_linux (standard Ubuntu kernels do)."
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

TOTAL_MB="$(free -m | awk '/^Mem:/{print $2}')"
DISK_MB="$(df -m --output=avail / | tail -1 | tr -d ' ')"
# Honest default cap: (total RAM - 2 GB host reserve) / 3 GB per Android 13 device.
SUGGESTED=$(( (TOTAL_MB - 2048) / 3072 ))
[ "$SUGGESTED" -lt 1 ] && SUGGESTED=1
TUNNEL_PORT="${TUNNEL_PORT:-23750}"

cat <<EOF

======================================================================
NODE READY: $NODE_ID ($ARCH)
Resources: ${TOTAL_MB} MB RAM / $(nproc) CPU / ${DISK_MB} MB disk free
Suggested maxDevices for this node: ${SUGGESTED}  ((RAM - 2048 MB reserve) / 3072 MB per device)

Connect this node to your hub in TWO steps:

1) On the HUB host, open a persistent SSH tunnel to this node's Docker API
   (pick a distinct local port per node; keep the tunnel running, e.g. as a
   systemd unit):

     ssh -N -L ${TUNNEL_PORT}:127.0.0.1:2375 <user>@<this node's public IP>

2) With the hub running PROVIDER=fleet, register the node through MCP
   (tool fleet_register_node) with:

     { "id": "${NODE_ID}", "kind": "redroid",
       "dockerUrl": "http://127.0.0.1:${TUNNEL_PORT}",
       "maxDevices": ${SUGGESTED}, "label": "Fleet node ${NODE_ID}" }

ADB note: each Redroid container's ADB is mapped to a loopback port ON THIS
NODE (see 'docker ps' here once devices exist). The hub runs adb against
127.0.0.1:<that port> on the HUB host, so forward each device port the same
way (add '-L <port>:127.0.0.1:<port>' to the tunnel command) — or run the
hub on this host. (The PROVIDER=oracle integration automates exactly these
per-device tunnels for a single OCI host; a fleet node managed by hand
needs the forwards kept up by the operator.)
NEVER expose 2375 or 5555 on a public interface.
======================================================================
EOF

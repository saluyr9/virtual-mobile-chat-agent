#!/usr/bin/env bash
set -euo pipefail
if [[ $EUID -ne 0 ]];then echo 'Run with sudo: sudo bash deploy/install-redroid-host.sh';exit 1;fi
apt-get update
apt-get install -y docker.io adb socat curl ca-certificates
systemctl enable --now docker
if ! lsmod | grep -q binder_linux;then modprobe binder_linux devices='binder,hwbinder,vndbinder' 2>/dev/null||true;fi
if ! grep -q binder /proc/filesystems 2>/dev/null;then echo 'WARNING: binder/binderfs kernel support is not available. Redroid will not boot without compatible kernel support.';fi
if grep -q binderfs /proc/filesystems 2>/dev/null;then
  mkdir -p /dev/binderfs
  if ! mountpoint -q /dev/binderfs;then mount -t binder binder /dev/binderfs 2>/dev/null || echo 'WARNING: could not mount binderfs automatically.';fi
  if mountpoint -q /dev/binderfs && ! grep -q '/dev/binderfs binder binder' /etc/fstab;then echo 'binder /dev/binderfs binder defaults 0 0' >> /etc/fstab;fi
fi
if [[ -d /dev/binderfs ]];then ls -l /dev/binderfs || true;fi
cat >/etc/systemd/system/docker-api-loopback.service <<'UNIT'
[Unit]
Description=Loopback-only Docker Engine API bridge for Virtual Mobile Agent
After=docker.service
Requires=docker.service
[Service]
ExecStart=/usr/bin/socat TCP-LISTEN:2375,bind=127.0.0.1,fork,reuseaddr UNIX-CONNECT:/var/run/docker.sock
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now docker-api-loopback.service
command -v adb >/dev/null&&adb start-server||true
cat <<'MSG'
Host setup completed. Docker API bridge is loopback-only (127.0.0.1:2375); DO NOT change it to 0.0.0.0.
This host must support binder/binderfs, privileged containers, sufficient CPU/RAM/storage, and an Android-compatible kernel.
MSG

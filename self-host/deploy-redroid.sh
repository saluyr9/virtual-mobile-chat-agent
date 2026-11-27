#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — PRODUCTION REDROID DEPLOYMENT SCRIPT
# Tested on: Ubuntu 22.04 LTS, Ubuntu 24.04 LTS, Debian 12, Oracle Cloud A1 ARM64
# ==============================================================================
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "${BLUE}${BOLD}====================================================================${NC}"
echo -e "${BLUE}${BOLD}  FREE VIRTUAL MASTER — REAL ANDROID AOSP CLOUD PHONE DEPLOYMENT   ${NC}"
echo -e "${BLUE}${BOLD}====================================================================${NC}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# 1. Root Check
if [ "${EUID:-$(id -u)}" -ne 0 ]; then
    echo -e "${RED}[ERROR] Please run this script with sudo or as root to configure kernel modules:${NC}"
    echo -e "  sudo ./deploy-redroid.sh"
    exit 1
fi

# 2. Run Compatibility Audit
echo -e "\n${BOLD}[1/7] Running Hardware & Kernel Compatibility Audit...${NC}"
if [ -f "${SCRIPT_DIR}/requirements-check.sh" ]; then
    chmod +x "${SCRIPT_DIR}/requirements-check.sh"
    if ! "${SCRIPT_DIR}/requirements-check.sh"; then
        echo -e "${RED}[FATAL] Host environment failed compatibility checks.${NC}"
        echo -e "Cannot proceed with installation on an incompatible host."
        exit 1
    fi
fi

# 3. Load Android Binder IPC Kernel Modules
echo -e "\n${BOLD}[2/7] Configuring Android Kernel Modules (binder_linux & ashmem)...${NC}"
KERNEL_VER=$(uname -r)

# Install kernel modules if missing on Ubuntu/Debian
if ! lsmod | grep -q binder_linux; then
    echo "Attempting to install linux-modules-extra-${KERNEL_VER}..."
    apt-get update -qq && apt-get install -y -qq "linux-modules-extra-${KERNEL_VER}" || true
    modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
fi

# Modern binderfs setup if /dev/binder is missing
if [ ! -e /dev/binder ]; then
    if grep -q binder /proc/filesystems 2>/dev/null; then
        echo "Configuring binderfs..."
        mkdir -p /dev/binderfs
        mount -t binder binder /dev/binderfs 2>/dev/null || true
        ln -sf /dev/binderfs/binder /dev/binder 2>/dev/null || true
        ln -sf /dev/binderfs/hwbinder /dev/hwbinder 2>/dev/null || true
        ln -sf /dev/binderfs/vndbinder /dev/vndbinder 2>/dev/null || true
    fi
fi

if [ -e /dev/binder ]; then
    echo -e "  ${GREEN}✓ /dev/binder is active.${NC}"
else
    echo -e "  ${YELLOW}! Warning: /dev/binder device node not found directly.${NC}"
    echo -e "    Redroid will attempt containerized binderfs fallback."
fi

modprobe ashmem_linux 2>/dev/null || true

# 4. Ensure Docker and ADB Tools Are Installed
echo -e "\n${BOLD}[3/7] Verifying Docker Engine and ADB...${NC}"
if ! command -v docker >/dev/null 2>&1; then
    echo "Installing Docker..."
    apt-get update -qq && apt-get install -y -qq docker.io
    systemctl enable --now docker
fi

if ! command -v adb >/dev/null 2>&1; then
    echo "Installing ADB..."
    apt-get update -qq && apt-get install -y -qq adb
fi

# 5. Prepare Persistent Storage Partition
echo -e "\n${BOLD}[4/7] Initializing Persistent Android Storage (/var/data/virtual_master_android)...${NC}"
DATA_DIR="/var/data/virtual_master_android"
mkdir -p "${DATA_DIR}"
chmod 777 "${DATA_DIR}"
echo -e "  ${GREEN}✓ Persistent storage ready at: ${DATA_DIR}${NC}"

# 6. Stop Existing Instance & Pull Redroid Image
echo -e "\n${BOLD}[5/7] Pulling Redroid Image & Starting Container...${NC}"
CONTAINER_NAME="virtual-master-redroid"
docker rm -f "${CONTAINER_NAME}" 2>/dev/null || true

ARCH=$(uname -m)
IMAGE="redroid/redroid:13.0.0-latest"
if [ "${ARCH}" = "aarch64" ] || [ "${ARCH}" = "arm64" ]; then
    echo "Detected ARM64 CPU architecture."
    IMAGE="redroid/redroid:13.0.0-arm64"
fi

echo "Pulling ${IMAGE}..."
docker pull "${IMAGE}"

echo "Starting container ${CONTAINER_NAME}..."
docker run -d \
    --name "${CONTAINER_NAME}" \
    --restart always \
    --privileged \
    --memory-swappiness=0 \
    -p 127.0.0.1:5555:5555 \
    -v "${DATA_DIR}:/data" \
    "${IMAGE}" \
    androidboot.hardware=mt6885 \
    ro.secure=0 \
    ro.boot.hwc=drm_minigbm \
    ro.opengles.version=196610 \
    androidboot.redroid_width=1080 \
    androidboot.redroid_height=2400 \
    androidboot.redroid_dpi=420 \
    androidboot.redroid_net_ndns=8.8.8.8

# 7. Real Android Boot Verification Loop
echo -e "\n${BOLD}[6/7] Waiting for Android AOSP to Boot (sys.boot_completed)...${NC}"
echo "Connecting local ADB..."
sleep 3
adb start-server >/dev/null 2>&1 || true
adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true

BOOTED=0
for i in $(seq 1 40); do
    STATUS=$(adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || echo "0")
    if [ "${STATUS}" = "1" ]; then
        BOOTED=1
        break
    fi
    echo "  [${i}/40] Android is booting (init system_server, surfaceflinger, package manager)..."
    sleep 3
done

if [ "${BOOTED}" -eq 1 ]; then
    echo -e "  ${GREEN}${BOLD}✓ ANDROID OS BOOT COMPLETED SUCCESSFULLY!${NC}"
    MODEL=$(adb -s 127.0.0.1:5555 shell getprop ro.product.model 2>/dev/null | tr -d '\r' || echo "AOSP Phone")
    VER=$(adb -s 127.0.0.1:5555 shell getprop ro.build.version.release 2>/dev/null | tr -d '\r' || echo "13")
    echo -e "  Model: ${BOLD}${MODEL}${NC}"
    echo -e "  Android Version: ${BOLD}Android ${VER}${NC}"
else
    echo -e "  ${YELLOW}! Android container is running, but sys.boot_completed is still in progress.${NC}"
    echo -e "    Check logs with: ./logs.sh"
fi

# 8. Start Outbound Pairing Agent
echo -e "\n${BOLD}[7/7] Launching Secure Outbound Agent...${NC}"
if command -v node >/dev/null 2>&1 && [ -f "${SCRIPT_DIR}/agent.js" ]; then
    echo "Starting agent.js in background..."
    nohup node "${SCRIPT_DIR}/agent.js" > "${SCRIPT_DIR}/logs/agent.log" 2>&1 &
    echo -e "  ${GREEN}✓ Agent started (PID: $!).${NC}"
else
    echo -e "  (To run the agent for zero-port remote access, install Node.js: apt install nodejs npm && node agent.js)"
fi

echo -e "\n${GREEN}${BOLD}====================================================================${NC}"
echo -e "${GREEN}${BOLD}  FREE VIRTUAL MASTER — REDROID INSTALLATION COMPLETE!              ${NC}"
echo -e "${GREEN}${BOLD}====================================================================${NC}"
echo ""
echo -e "Next steps for mobile phone access:"
echo -e "  1. Open FREE VIRTUAL MASTER in Chrome on your phone."
echo -e "  2. If using Secure Agent: Your phone will automatically detect this device!"
echo -e "  3. If connecting directly via IP: Run ./firewall-setup.sh and enter your server's IP in the web interface."
echo ""

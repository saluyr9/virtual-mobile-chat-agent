#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER - HOST COMPATIBILITY & REQUIREMENTS CHECKER
# Inspects Linux Kernel, Architecture, Binder IPC, Docker & Hardware Resources
# ==============================================================================
set -u

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
BOLD='\033[1m'
NC='\033[0m'

ERRORS=0
WARNINGS=0

echo -e "${BLUE}${BOLD}====================================================================${NC}"
echo -e "${BLUE}${BOLD}   FREE VIRTUAL MASTER — HOST COMPATIBILITY & PREREQUISITE AUDIT   ${NC}"
echo -e "${BLUE}${BOLD}====================================================================${NC}"
echo ""

# 1. Operating System
echo -e "${BOLD}[1/11] Checking Operating System...${NC}"
if [ -f /etc/os-release ]; then
    . /etc/os-release
    OS_NAME="${NAME:-Linux}"
    OS_VER="${VERSION_ID:-Unknown}"
    echo -e "  OS: ${OS_NAME} ${OS_VER}"
    if echo "${ID:-}" | grep -Eq 'ubuntu|debian'; then
        echo -e "  ${GREEN}✓ Supported Linux distribution: ${OS_NAME}${NC}"
    else
        echo -e "  ${YELLOW}! Non-Debian/Ubuntu distribution detected (${OS_NAME}). Manual binder setup may be required.${NC}"
        WARNINGS=$((WARNINGS + 1))
    fi
else
    echo -e "  ${YELLOW}! Cannot detect OS release file.${NC}"
    WARNINGS=$((WARNINGS + 1))
fi

# 2. Kernel Version
echo -e "\n${BOLD}[2/11] Checking Linux Kernel Version...${NC}"
KERNEL_VER=$(uname -r)
KERNEL_MAJOR=$(echo "${KERNEL_VER}" | cut -d. -f1)
KERNEL_MINOR=$(echo "${KERNEL_VER}" | cut -d. -f2)
echo -e "  Kernel: ${KERNEL_VER}"

# Check for gVisor sandbox container
if uname -a | grep -qi "gvisor"; then
    echo -e "  ${RED}✗ FATAL: gVisor container sandbox detected!${NC}"
    echo -e "    gVisor is a user-space application sandbox that prevents loading the"
    echo -e "    Linux kernel binder_linux module and running privileged Docker."
    echo -e "    Redroid CANNOT run inside this sandbox."
    echo -e "    ${YELLOW}Action: Run this script on a standard Linux VPS or PC (Ubuntu 22.04/24.04).${NC}"
    ERRORS=$((ERRORS + 1))
elif [ "${KERNEL_MAJOR}" -ge 5 ] || ([ "${KERNEL_MAJOR}" -eq 4 ] && [ "${KERNEL_MINOR}" -ge 18 ]); then
    echo -e "  ${GREEN}✓ Kernel version ${KERNEL_VER} meets Android AOSP requirements (>= 4.18).${NC}"
else
    echo -e "  ${RED}✗ Kernel version ${KERNEL_VER} is too old. Kernel >= 5.4 recommended.${NC}"
    ERRORS=$((ERRORS + 1))
fi

# 3. CPU Architecture
echo -e "\n${BOLD}[3/11] Checking CPU Architecture...${NC}"
ARCH=$(uname -m)
echo -e "  Architecture: ${ARCH}"
if [ "${ARCH}" = "x86_64" ] || [ "${ARCH}" = "aarch64" ] || [ "${ARCH}" = "arm64" ]; then
    echo -e "  ${GREEN}✓ Architecture ${ARCH} is supported by official Redroid images.${NC}"
else
    echo -e "  ${RED}✗ Unsupported architecture: ${ARCH}. Redroid requires x86_64 or arm64/aarch64.${NC}"
    ERRORS=$((ERRORS + 1))
fi

# 4. CPU Cores & Memory
echo -e "\n${BOLD}[4/11] Checking Hardware Resources (CPU & RAM)...${NC}"
CORES=$(nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo || echo 1)
echo -e "  CPU Cores: ${CORES}"
if [ "${CORES}" -ge 2 ]; then
    echo -e "  ${GREEN}✓ CPU cores (${CORES}) meets minimum (2 cores).${NC}"
else
    echo -e "  ${YELLOW}! Only ${CORES} CPU core detected. 2+ cores recommended for smooth 60 FPS Android.${NC}"
    WARNINGS=$((WARNINGS + 1))
fi

TOTAL_MEM_KB=$(grep MemTotal /proc/meminfo 2>/dev/null | awk '{print $2}' || echo 0)
TOTAL_MEM_MB=$((TOTAL_MEM_KB / 1024))
echo -e "  Total RAM: ${TOTAL_MEM_MB} MB"
if [ "${TOTAL_MEM_MB}" -ge 3000 ]; then
    echo -e "  ${GREEN}✓ RAM (${TOTAL_MEM_MB} MB) is sufficient for Android 13/14 AOSP.${NC}"
elif [ "${TOTAL_MEM_MB}" -ge 1800 ]; then
    echo -e "  ${YELLOW}! RAM (${TOTAL_MEM_MB} MB) is low. Android may experience memory pressure with heavy apps.${NC}"
    WARNINGS=$((WARNINGS + 1))
else
    echo -e "  ${RED}✗ Insufficient RAM (${TOTAL_MEM_MB} MB). Minimum 2048 MB required for Android boot.${NC}"
    ERRORS=$((ERRORS + 1))
fi

# 5. Disk Space
echo -e "\n${BOLD}[5/11] Checking Available Disk Space...${NC}"
DISK_AVAIL_MB=$(df -m . 2>/dev/null | tail -1 | awk '{print $4}' || echo 0)
echo -e "  Available Disk Space: ${DISK_AVAIL_MB} MB"
if [ "${DISK_AVAIL_MB}" -ge 10000 ]; then
    echo -e "  ${GREEN}✓ Disk space (${DISK_AVAIL_MB} MB) is sufficient (>= 10 GB).${NC}"
elif [ "${DISK_AVAIL_MB}" -ge 4000 ]; then
    echo -e "  ${YELLOW}! Disk space is tight (${DISK_AVAIL_MB} MB). Clean up unused files if installing large apps.${NC}"
    WARNINGS=$((WARNINGS + 1))
else
    echo -e "  ${RED}✗ Insufficient disk space (${DISK_AVAIL_MB} MB). Minimum 4000 MB required for Redroid image and /data.${NC}"
    ERRORS=$((ERRORS + 1))
fi

# 6. Docker Engine
echo -e "\n${BOLD}[6/11] Checking Docker Engine...${NC}"
if command -v docker >/dev/null 2>&1; then
    DOCKER_VER=$(docker --version 2>/dev/null || echo "Unknown")
    echo -e "  Docker Version: ${DOCKER_VER}"
    if docker info >/dev/null 2>&1; then
        echo -e "  ${GREEN}✓ Docker daemon is active and responding.${NC}"
    else
        echo -e "  ${YELLOW}! Docker is installed but daemon is not running or current user lacks sudo/group rights.${NC}"
        WARNINGS=$((WARNINGS + 1))
    fi
else
    echo -e "  ${YELLOW}! Docker is not installed. deploy-redroid.sh will attempt automated installation.${NC}"
    WARNINGS=$((WARNINGS + 1))
fi

# 7. Docker Compose
echo -e "\n${BOLD}[7/11] Checking Docker Compose...${NC}"
if docker compose version >/dev/null 2>&1; then
    COMPOSE_VER=$(docker compose version 2>/dev/null)
    echo -e "  ${GREEN}✓ Docker Compose plugin available: ${COMPOSE_VER}${NC}"
elif command -v docker-compose >/dev/null 2>&1; then
    COMPOSE_VER=$(docker-compose --version 2>/dev/null)
    echo -e "  ${GREEN}✓ Standalone docker-compose available: ${COMPOSE_VER}${NC}"
else
    echo -e "  ${YELLOW}! Docker Compose not found. Standard docker run will be used.${NC}"
fi

# 8. Android Binder IPC Kernel Modules
echo -e "\n${BOLD}[8/11] Checking Android Binder IPC Module Support...${NC}"
BINDER_OK=0
if [ -e /dev/binder ] && [ -e /dev/hwbinder ] && [ -e /dev/vndbinder ]; then
    echo -e "  ${GREEN}✓ /dev/binder, /dev/hwbinder, and /dev/vndbinder device nodes are active!${NC}"
    BINDER_OK=1
elif [ -e /dev/binder ]; then
    echo -e "  ${GREEN}✓ /dev/binder device node is present.${NC}"
    BINDER_OK=1
elif grep -q binder /proc/filesystems 2>/dev/null; then
    echo -e "  ${GREEN}✓ binderfs is supported in the Linux kernel.${NC}"
    BINDER_OK=1
else
    # Try modprobe if running as root
    if [ "${EUID:-$(id -u)}" -eq 0 ]; then
        modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
        if [ -e /dev/binder ]; then
            echo -e "  ${GREEN}✓ Successfully loaded binder_linux kernel module!${NC}"
            BINDER_OK=1
        fi
    fi
fi

if [ "${BINDER_OK}" -eq 0 ]; then
    echo -e "  ${YELLOW}! Android binder module is not currently loaded.${NC}"
    echo -e "    Ubuntu/Debian can install it with:"
    echo -e "    sudo apt-get install -y linux-modules-extra-\$(uname -r)"
    echo -e "    sudo modprobe binder_linux devices=\"binder,hwbinder,vndbinder\""
    echo -e "    Kernel 5.10+ (Ubuntu 22.04/24.04) has native binderfs support."
fi

# 9. Ashmem Module
echo -e "\n${BOLD}[9/11] Checking Android Shared Memory (ashmem)...${NC}"
if [ -e /dev/ashmem ] || grep -qi ashmem /proc/modules 2>/dev/null; then
    echo -e "  ${GREEN}✓ ashmem module / device present.${NC}"
else
    echo -e "  (Note: Modern kernels >= 5.18 use memfd instead of ashmem; Redroid 13/14 supports this natively)."
fi

# 10. Port Availability (5555 for ADB, 5556 for Agent)
echo -e "\n${BOLD}[10/11] Checking Port Availability (5555 & 5556)...${NC}"
for PORT in 5555 5556; do
    if command -v ss >/dev/null 2>&1; then
        PORT_IN_USE=$(ss -tln 2>/dev/null | grep -c ":${PORT} " || true)
    elif command -v netstat >/dev/null 2>&1; then
        PORT_IN_USE=$(netstat -tln 2>/dev/null | grep -c ":${PORT} " || true)
    else
        PORT_IN_USE=0
    fi
    PORT_IN_USE=$(echo "${PORT_IN_USE}" | tr -dc '0-9')
    PORT_IN_USE=${PORT_IN_USE:-0}

    if [ "${PORT_IN_USE}" -gt 0 ] 2>/dev/null; then
        echo -e "  ${YELLOW}! Port ${PORT} is currently in use. Existing service may need to be stopped.${NC}"
        WARNINGS=$((WARNINGS + 1))
    else
        echo -e "  ${GREEN}✓ Port ${PORT} is free.${NC}"
    fi
done

# 11. Storage Mount Path Permissions
echo -e "\n${BOLD}[11/11] Checking Storage Permissions...${NC}"
DATA_DIR="/var/data/virtual_master_android"
if [ "${EUID:-$(id -u)}" -eq 0 ]; then
    mkdir -p "${DATA_DIR}" 2>/dev/null || true
    if [ -d "${DATA_DIR}" ]; then
        chmod 777 "${DATA_DIR}" 2>/dev/null || true
        echo -e "  ${GREEN}✓ Storage mount path ${DATA_DIR} is writable.${NC}"
    else
        echo -e "  ${RED}✗ Cannot create persistent storage path ${DATA_DIR}.${NC}"
        ERRORS=$((ERRORS + 1))
    fi
else
    echo -e "  (Run with sudo or as root to create system persistent storage directory ${DATA_DIR})"
fi

# Summary
echo -e "\n${BLUE}${BOLD}====================================================================${NC}"
echo -e "AUDIT RESULTS: ${ERRORS} Fatal Error(s), ${WARNINGS} Warning(s)"
echo -e "${BLUE}${BOLD}====================================================================${NC}"

if [ "${ERRORS}" -gt 0 ]; then
    echo -e "${RED}${BOLD}STATUS: INCOMPATIBLE HOST${NC}"
    echo -e "This host does not satisfy Redroid's mandatory requirements."
    echo -e "Recommended host options for FREE VIRTUAL MASTER:"
    echo -e "  1. Oracle Cloud Always-Free Tier (4 vCPU ARM64, 24GB RAM, Ubuntu 22.04 or 24.04)"
    echo -e "  2. Standard Ubuntu 22.04/24.04 Linux VPS (Hetzner, DigitalOcean, Linode, AWS EC2)"
    echo -e "  3. Local PC / Laptop / Homelab running Ubuntu Linux or Windows WSL2 with KVM"
    exit 1
elif [ "${WARNINGS}" -gt 0 ]; then
    echo -e "${YELLOW}${BOLD}STATUS: COMPATIBLE WITH WARNINGS${NC}"
    echo -e "Host can run Redroid. Proceed with ./deploy-redroid.sh"
    exit 0
else
    echo -e "${GREEN}${BOLD}STATUS: 100% FULLY COMPATIBLE!${NC}"
    echo -e "Host is optimal for running Redroid Android AOSP 13/14."
    exit 0
fi

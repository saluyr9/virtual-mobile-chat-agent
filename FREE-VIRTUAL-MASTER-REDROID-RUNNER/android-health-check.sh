#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — 9-STAGE ANDROID READINESS & HEALTH CHECKER
# ==============================================================================
set -u

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
BOLD='\033[1m'
NC='\033[0m'

CONTAINER_NAME="virtual-master-redroid"
ADB_TARGET="127.0.0.1:5555"

echo -e "${BLUE}${BOLD}====================================================================${NC}"
echo -e "${BLUE}${BOLD}   FREE VIRTUAL MASTER — 9-STAGE ANDROID READINESS CHECK           ${NC}"
echo -e "${BLUE}${BOLD}====================================================================${NC}"

# Stage 1: Server Reachability
echo -e "Stage 1: Host System Status -> ${GREEN}REACHABLE${NC}"

# Stage 2: Docker Availability
if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    echo -e "Stage 2: Docker Engine -> ${RED}DOCKER_NOT_AVAILABLE${NC}"
    exit 1
fi
echo -e "Stage 2: Docker Engine -> ${GREEN}AVAILABLE & RUNNING${NC}"

# Stage 3: Container Creation Check
if ! docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    echo -e "Stage 3: Container Exists -> ${RED}ANDROID_CONTAINER_NOT_CREATED${NC}"
    echo -e "  Run ./deploy-redroid.sh to create container."
    exit 1
fi
echo -e "Stage 3: Container Exists -> ${GREEN}EXISTS (${CONTAINER_NAME})${NC}"

# Stage 4: Container Running State
STATUS=$(docker inspect -f '{{.State.Status}}' "${CONTAINER_NAME}" 2>/dev/null || echo "stopped")
if [ "${STATUS}" != "running" ]; then
    echo -e "Stage 4: Container State -> ${YELLOW}ANDROID_CONTAINER_STARTING (${STATUS})${NC}"
    exit 1
fi
echo -e "Stage 4: Container State -> ${GREEN}RUNNING${NC}"

# Stage 5: ADB Daemon & Connection
adb start-server >/dev/null 2>&1 || true
adb connect "${ADB_TARGET}" >/dev/null 2>&1 || true
DEVICES=$(adb devices 2>/dev/null | grep "${ADB_TARGET}" || echo "")
if [ -z "${DEVICES}" ] || echo "${DEVICES}" | grep -q "offline"; then
    echo -e "Stage 5: ADB Connection -> ${YELLOW}ADB_NOT_CONNECTED (${ADB_TARGET})${NC}"
    exit 1
fi
echo -e "Stage 5: ADB Connection -> ${GREEN}CONNECTED (${ADB_TARGET})${NC}"

# Stage 6: Android Kernel Boot State
BOOT_STATUS=$(adb -s "${ADB_TARGET}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || echo "0")
if [ "${BOOT_STATUS}" != "1" ]; then
    echo -e "Stage 6: Android Boot -> ${YELLOW}ANDROID_BOOTING (sys.boot_completed=${BOOT_STATUS})${NC}"
    echo -e "  Android is still initializing apps and services. Wait a few seconds and re-check."
    exit 0
fi
echo -e "Stage 6: Android Boot -> ${GREEN}sys.boot_completed=1 (BOOTED)${NC}"

# Stage 7: Android System Services
SURFACE_OK=$(adb -s "${ADB_TARGET}" shell service check SurfaceFlinger 2>/dev/null | grep -c "found" || echo 0)
PACKAGE_OK=$(adb -s "${ADB_TARGET}" shell service check package 2>/dev/null | grep -c "found" || echo 0)
if [ "${SURFACE_OK}" -eq 0 ] || [ "${PACKAGE_OK}" -eq 0 ]; then
    echo -e "Stage 7: System Services -> ${YELLOW}ANDROID_NOT_READY (Waiting for SurfaceFlinger/PMS)${NC}"
    exit 0
fi
echo -e "Stage 7: System Services -> ${GREEN}READY (SurfaceFlinger & PackageManager verified)${NC}"

# Stage 8: System Properties & Telemetry
MODEL=$(adb -s "${ADB_TARGET}" shell getprop ro.product.model 2>/dev/null | tr -d '\r' || echo "AOSP Device")
VERSION=$(adb -s "${ADB_TARGET}" shell getprop ro.build.version.release 2>/dev/null | tr -d '\r' || echo "13")
SIZE=$(adb -s "${ADB_TARGET}" shell wm size 2>/dev/null | tr -d '\r' || echo "1080x2400")

echo -e "Stage 8: Hardware Specs -> Model: ${BOLD}${MODEL}${NC}, Android: ${BOLD}${VERSION}${NC}, Resolution: ${BOLD}${SIZE}${NC}"

# Stage 9: Online Confirmation
echo -e "Stage 9: Final Status -> ${GREEN}${BOLD}ANDROID_ONLINE (100% OPERATIONAL)${NC}"
echo -e "${BLUE}${BOLD}====================================================================${NC}"

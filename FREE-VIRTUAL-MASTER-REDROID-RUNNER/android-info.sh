#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — ANDROID SYSTEM PROPERTIES & TELEMETRY
# ==============================================================================
set -u

ADB_TARGET="127.0.0.1:5555"

echo "=== ANDROID SYSTEM INFORMATION ==="
echo "Model:             $(adb -s ${ADB_TARGET} shell getprop ro.product.model 2>/dev/null | tr -d '\r')"
echo "Manufacturer:      $(adb -s ${ADB_TARGET} shell getprop ro.product.manufacturer 2>/dev/null | tr -d '\r')"
echo "Android Version:   $(adb -s ${ADB_TARGET} shell getprop ro.build.version.release 2>/dev/null | tr -d '\r')"
echo "SDK API Level:     $(adb -s ${ADB_TARGET} shell getprop ro.build.version.sdk 2>/dev/null | tr -d '\r')"
echo "Security Patch:    $(adb -s ${ADB_TARGET} shell getprop ro.build.version.security_patch 2>/dev/null | tr -d '\r')"
echo "Build Fingerprint: $(adb -s ${ADB_TARGET} shell getprop ro.build.fingerprint 2>/dev/null | tr -d '\r')"
echo "Display Size:      $(adb -s ${ADB_TARGET} shell wm size 2>/dev/null | tr -d '\r')"
echo "Display Density:   $(adb -s ${ADB_TARGET} shell wm density 2>/dev/null | tr -d '\r')"
echo "Boot Completed:    $(adb -s ${ADB_TARGET} shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')"
echo ""
echo "=== INSTALLED 3RD-PARTY APPLICATIONS ==="
adb -s ${ADB_TARGET} shell pm list packages -3 2>/dev/null || echo "None"
echo ""
echo "=== DISK USAGE (/data) ==="
adb -s ${ADB_TARGET} shell df -h /data 2>/dev/null || echo "Unable to query /data"

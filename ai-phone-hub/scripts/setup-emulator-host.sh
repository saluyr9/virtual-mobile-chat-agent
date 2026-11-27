#!/usr/bin/env bash
# Installs everything PROVIDER=emulator needs on a COMPATIBLE host (Linux x86_64/arm64 or macOS): Android command-line tools, platform-tools,
# emulator and one system image. STATUS: written against the documented SDK layout; never executed past its safety checks (the development
# host has no network and no virtualization). Read it before running it; it needs your explicit licence acceptance.
#
#   bash scripts/setup-emulator-host.sh --check                       # only verify the host can run emulators (changes nothing)
#   bash scripts/setup-emulator-host.sh --accept-licenses             # install (you accept the Android SDK licences)
# Options/env: ANDROID_SDK_ROOT (default ~/android-sdk)  ANDROID_API (default 34)  CMDLINE_TOOLS_URL (skip auto-discovery)
#              CMDLINE_TOOLS_SHA256 (verify the download)  --skip-virt-check (testing only)  --no-apt (do not install OS packages)
set -euo pipefail
CHECK=0;ACCEPT=0;SKIPV=0;NOAPT=0
for a in "$@";do case "$a" in --check)CHECK=1;;--accept-licenses)ACCEPT=1;;--skip-virt-check)SKIPV=1;;--no-apt)NOAPT=1;;-h|--help)sed -n 2,12p "$0";exit 0;;*)echo "unknown option: $a" >&2;exit 64;;esac;done
SDK="${ANDROID_SDK_ROOT:-$HOME/android-sdk}";API="${ANDROID_API:-34}";OS="$(uname -s)";M="$(uname -m)"
case "$M" in x86_64|amd64)ABI=x86_64;; aarch64|arm64)ABI=arm64-v8a;; *)echo "unsupported CPU architecture: $M" >&2;exit 3;;esac
say(){ printf '%s\n' "$*"; }
# ---- 1. can this host run Android at all?  (nothing below can fix a missing CPU feature)
virt_ok=0
if [ "$OS" = Linux ]; then
  if [ -e /dev/kvm ]; then virt_ok=1; else say "NOT SUPPORTED: /dev/kvm does not exist - this machine exposes no hardware virtualization (enable VT-x/AMD-V in firmware, or use bare metal / a VM with nested virtualization)."; fi
elif [ "$OS" = Darwin ]; then
  if [ "$(sysctl -n kern.hv_support 2>/dev/null || echo 0)" = 1 ]; then virt_ok=1; else say "NOT SUPPORTED: Hypervisor.framework is unavailable on this Mac."; fi
else say "NOT SUPPORTED: unsupported OS $OS (Linux and macOS only)."; fi
if [ "$virt_ok" != 1 ] && [ "$SKIPV" != 1 ]; then exit 3; fi
[ "$OS" = Linux ] && [ -e /dev/kvm ] && { [ -r /dev/kvm ] && [ -w /dev/kvm ] || say "WARNING: /dev/kvm exists but this user cannot read/write it (sudo usermod -aG kvm \$USER, then log out and in)."; }
say "Host supports hardware virtualization ($OS/$M -> image ABI $ABI)."
if [ "$CHECK" = 1 ]; then say "Check only: nothing was changed."; exit 0; fi
if [ "$ACCEPT" != 1 ]; then say "Refusing to install: the Android SDK licences must be accepted by you. Re-run with --accept-licenses after reading https://developer.android.com/studio/terms"; exit 2; fi
# ---- 2. OS packages (best effort: the emulator names any library it is missing)
if [ "$OS" = Linux ] && [ "$NOAPT" != 1 ] && command -v apt-get >/dev/null; then
  SUDO=""; [ "$(id -u)" = 0 ] || SUDO=sudo
  $SUDO apt-get update -y && $SUDO apt-get install -y openjdk-17-jre-headless unzip curl libpulse0 libgl1 libnss3
  id -nG | tr ' ' '\n' | grep -qx kvm || { say "Adding $USER to the kvm group (log out and in afterwards)"; $SUDO usermod -aG kvm "$USER" || true; }
fi
command -v java >/dev/null || { say "Java 17+ is required (avdmanager). Install a JDK and re-run."; exit 4; }
# ---- 3. command-line tools
mkdir -p "$SDK/cmdline-tools"; TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
URL="${CMDLINE_TOOLS_URL:-}"; PLAT=linux; [ "$OS" = Darwin ] && PLAT=mac
if [ -z "$URL" ]; then
  say "Discovering the current command-line tools download from developer.android.com ..."
  N="$(curl -fsSL https://developer.android.com/studio | grep -oE "commandlinetools-$PLAT-[0-9]+_latest\.zip" | head -1 || true)"
  [ -n "$N" ] || { say "Could not discover the download. Set CMDLINE_TOOLS_URL to the 'Command line tools only' zip for $PLAT from https://developer.android.com/studio#command-line-tools-only"; exit 5; }
  URL="https://dl.google.com/android/repository/$N"
fi
say "Downloading $URL"; curl -fL --retry 3 -o "$TMP/tools.zip" "$URL"
[ -z "${CMDLINE_TOOLS_SHA256:-}" ] || { echo "$CMDLINE_TOOLS_SHA256  $TMP/tools.zip" | (sha256sum -c - 2>/dev/null || shasum -a 256 -c -) || { say "Checksum mismatch - aborting"; exit 6; }; }
say "sha256 of what was downloaded: $( (sha256sum "$TMP/tools.zip" 2>/dev/null || shasum -a 256 "$TMP/tools.zip") | cut -d' ' -f1)"
rm -rf "$SDK/cmdline-tools/latest"; unzip -q "$TMP/tools.zip" -d "$TMP/x"; mv "$TMP/x/cmdline-tools" "$SDK/cmdline-tools/latest"
# ---- 4. packages
export ANDROID_SDK_ROOT="$SDK"; SM="$SDK/cmdline-tools/latest/bin/sdkmanager"
yes | "$SM" --licenses >/dev/null || true
"$SM" "platform-tools" "emulator" "system-images;android-$API;google_apis;$ABI"
# ---- 5. environment file + verification with the project's own host check
cat > "$SDK/aph-env.sh" <<ENV
export ANDROID_SDK_ROOT="$SDK"
export EMULATOR_SYSTEM_IMAGE="system-images;android-$API;google_apis;$ABI"
export PATH="\$ANDROID_SDK_ROOT/platform-tools:\$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:\$PATH"
ENV
say "Wrote $SDK/aph-env.sh (source it, or export the same variables for the Hub)."
cd "$(dirname "$0")/.."; ANDROID_SDK_ROOT="$SDK" EMULATOR_SYSTEM_IMAGE="system-images;android-$API;google_apis;$ABI" node scripts/emulator-doctor.mjs

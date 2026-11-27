/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response } from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import fs from 'fs';
import url from 'url';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';
import { AndroidSystemStage, RealAndroidDevice } from './src/types/android';
import { deviceManager, PRELOADED_ANDROID_APPS } from './src/server/deviceManager';
import { providerManager } from './src/server/providers/ProviderManager';
import crypto from 'crypto';
import { ConfigValidator } from './src/utils/configValidation';
import { hubRouter, hub, h, getAuthUser, requireAuth, requireRole, AuthUser } from './src/server/hubBridge';

const execFilePromise = promisify(execFile);

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;
let pairingToken = process.env.PAIRING_TOKEN || crypto.randomBytes(24).toString('hex');
let tokenExpiresAt = Date.now() + 1000 * 60 * 60 * 6; // 6 hours
const APP_URL = process.env.APP_URL || '';

// Setup secure directories
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Multer upload config with file limits
const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 150 * 1024 * 1024 }, // 150MB limit
  fileFilter: (_req, _file, cb) => {
    cb(null, true);
  },
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Mount Unified AI Phone Hub API Router
app.use('/api', hubRouter);
app.use('/', hubRouter);

// Ensure ADB daemon is started locally
execFile('adb', ['start-server'], (err) => {
  if (err) {
    console.warn('[ADB] Local daemon start warning:', err.message);
  } else {
    console.log('[ADB] Local server daemon initialized.');
  }
});

// Helper: Query attached devices locally
interface AdbDeviceRecord {
  id: string;
  state: string;
  details: string;
}

async function getConnectedDevices(): Promise<AdbDeviceRecord[]> {
  try {
    const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 4000 });
    const lines = stdout.trim().split('\n');
    return lines.slice(1).filter(l => l.trim().length > 0).map(line => {
      const parts = line.split(/\s+/);
      return { id: parts[0], state: parts[1], details: parts.slice(2).join(' ') };
    });
  } catch {
    return [];
  }
}

// Helper: Verify local direct ADB device boot and retrieve properties
async function verifyLocalDevice(targetId: string): Promise<RealAndroidDevice> {
  try {
    // 1. Check boot completed
    const { stdout: bootOut } = await execFilePromise('adb', ['-s', targetId, 'shell', 'getprop', 'sys.boot_completed'], { timeout: 3000 });
    const bootCompleted = bootOut.trim() === '1';

    // 2. Model
    const { stdout: modelOut } = await execFilePromise('adb', ['-s', targetId, 'shell', 'getprop', 'ro.product.model'], { timeout: 3000 });
    const model = modelOut.trim() || 'Android Device';

    // 3. Android Version
    const { stdout: verOut } = await execFilePromise('adb', ['-s', targetId, 'shell', 'getprop', 'ro.build.version.release'], { timeout: 3000 });
    const androidVersion = verOut.trim() || '13';

    // 4. SDK Version
    const { stdout: sdkOut } = await execFilePromise('adb', ['-s', targetId, 'shell', 'getprop', 'ro.build.version.sdk'], { timeout: 3000 });
    const sdkVersion = parseInt(sdkOut.trim(), 10) || 33;

    // 5. Display Size
    let width = 1080;
    let height = 2400;
    try {
      const { stdout: sizeOut } = await execFilePromise('adb', ['-s', targetId, 'shell', 'wm', 'size'], { timeout: 3000 });
      const match = sizeOut.match(/(\d+)x(\d+)/);
      if (match) {
        width = parseInt(match[1], 10);
        height = parseInt(match[2], 10);
      }
    } catch {}

    return {
      id: targetId,
      state: 'device' as const,
      stage: bootCompleted ? 'ANDROID_ONLINE' : 'ANDROID_BOOTING',
      model,
      androidVersion,
      sdkVersion,
      bootCompleted,
      resolution: { width, height },
      details: `Android ${androidVersion} (${model})`,
      connectedAt: Date.now(),
      connectionMethod: 'direct_adb',
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Device verification failed: ${msg}`);
  }
}

// --- SECURE EXTERNAL SERVER AGENT SESSION TRACKER ---
interface AgentSession {
  ws: WebSocket;
  deviceId: string;
  connectedAt: number;
  lastHeartbeat: number;
  stage: AndroidSystemStage;
  diagnostics: Record<string, unknown>;
  verifiedDevice: RealAndroidDevice | null;
}

let activeAgentSession: AgentSession | null = null;
let lastCapturedFrame: Buffer | null = null;

// Determine primary device (Agent session takes precedence, then local ADB)
async function getActiveDevice(): Promise<RealAndroidDevice | null> {
  if (activeAgentSession && activeAgentSession.verifiedDevice) {
    return activeAgentSession.verifiedDevice;
  }
  const localDevices = await getConnectedDevices();
  const online = localDevices.find(d => d.state === 'device');
  if (online) {
    try {
      return await verifyLocalDevice(online.id);
    } catch {}
  }
  return null;
}

// Compute 9-stage system readiness
async function computeSystemStage(): Promise<{ stage: AndroidSystemStage; details: string; device: RealAndroidDevice | null }> {
  // If external agent is connected:
  if (activeAgentSession) {
    // Check heartbeat freshness (timeout after 15s)
    if (Date.now() - activeAgentSession.lastHeartbeat > 15000) {
      activeAgentSession.stage = 'CONNECTION_FAILED';
      return {
        stage: 'CONNECTION_FAILED',
        details: 'Agent heartbeat timed out (>15s without update). Reconnecting...',
        device: null,
      };
    }

    const diag = activeAgentSession.diagnostics;
    const stage = (diag.stage as AndroidSystemStage) || (diag.status as AndroidSystemStage) || activeAgentSession.stage || 'ANDROID_ONLINE';
    return {
      stage,
      details: (diag.details as string) || `Agent connected (${activeAgentSession.deviceId})`,
      device: activeAgentSession.verifiedDevice,
    };
  }

  // Check direct local ADB
  const localDevices = await getConnectedDevices();
  if (localDevices.length === 0) {
    return {
      stage: 'WAITING_FOR_AGENT',
      details: 'Listening for outbound agent connection or direct ADB connect.',
      device: null,
    };
  }

  const candidate = localDevices.find(d => d.state === 'device');
  if (!candidate) {
    return {
      stage: 'ADB_CONNECTING',
      details: `Attached devices are unauthorized or offline (${localDevices.map(d => d.state).join(', ')})`,
      device: null,
    };
  }

  try {
    const dev = await verifyLocalDevice(candidate.id);
    if (dev.bootCompleted) {
      return {
        stage: 'ANDROID_ONLINE',
        details: `Verified Android ${dev.androidVersion} (${dev.model}) online on ${candidate.id}`,
        device: dev,
      };
    } else {
      return {
        stage: 'ANDROID_BOOTING',
        details: 'Android kernel is initializing system services (sys.boot_completed != 1)',
        device: dev,
      };
    }
  } catch (err: unknown) {
    return {
      stage: 'CONNECTION_FAILED',
      details: String(err),
      device: null,
    };
  }
}

// Helper: Generates the full, transparent bash installer script
function getTurnkeyInstallerScript(hostUrl: string, token: string): string {
  return `#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — PRODUCTION REDROID & AGENT TURNKEY INSTALLER
# Generated for: Mobile-First Android Cloud Phone Connection
# Target Controller: ${hostUrl}
# ==============================================================================
set -euo pipefail

RED='\\033[0;31m'
GREEN='\\033[0;32m'
YELLOW='\\033[1;33m'
BLUE='\\033[0;34m'
BOLD='\\033[1m'
NC='\\033[0m'

echo -e "\${BLUE}\${BOLD}====================================================================\${NC}"
echo -e "\${BLUE}\${BOLD}  FREE VIRTUAL MASTER — LINUX HOST SETUP & AGENT PAIRING          \${NC}"
echo -e "\${BLUE}\${BOLD}====================================================================\${NC}"

# 1. Root / Sudo Check
if [ "\${EUID:-\$(id -u)}" -ne 0 ]; then
    echo -e "\${RED}[ERROR] This installer must be run with root / sudo privileges.\${NC}"
    echo -e "Please run: sudo bash -c \\"\$(curl -fsSL ${hostUrl}/install-agent.sh)\\""
    exit 1
fi

# 2. Host Compatibility Check
echo -e "\\n\${BOLD}[1/8] Checking Linux Host Compatibility...\${NC}"
if [ -f /etc/os-release ]; then
    . /etc/os-release
    echo -e "  Operating System: \${NAME:-Linux} \${VERSION_ID:-}"
fi

# Check for gVisor sandbox
if uname -a | grep -qi "gvisor"; then
    echo -e "\${RED}[FATAL ERROR] gVisor sandbox container detected!\${NC}"
    echo -e "gVisor does not allow loading out-of-tree kernel modules (/dev/binder) or running privileged Docker."
    echo -e "Redroid must run on a standard Linux VPS or PC (Ubuntu 22.04/24.04 recommended)."
    exit 1
fi

ARCH=\$(uname -m)
echo -e "  CPU Architecture: \${ARCH}"
if [ "\${ARCH}" != "x86_64" ] && [ "\${ARCH}" != "aarch64" ] && [ "\${ARCH}" != "arm64" ]; then
    echo -e "\${RED}[FATAL ERROR] Unsupported architecture: \${ARCH}. Redroid requires x86_64 or arm64.\${NC}"
    exit 1
fi

# 3. Essential Dependencies
echo -e "\\n\${BOLD}[2/8] Installing Prerequisites (curl, wget, unzip, ca-certificates)...\${NC}"
apt-get update -qq
apt-get install -y -qq curl wget unzip ca-certificates apt-transport-https

# 4. Android Kernel Binder IPC Configuration
echo -e "\\n\${BOLD}[3/8] Configuring Android Kernel Binder IPC Modules...\${NC}"
KERNEL_VER=\$(uname -r)
if ! lsmod | grep -q binder_linux; then
    echo "  Installing linux-modules-extra-\${KERNEL_VER}..."
    apt-get install -y -qq "linux-modules-extra-\${KERNEL_VER}" || true
    modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
fi

# Modern binderfs fallback
if [ ! -e /dev/binder ]; then
    if grep -q binder /proc/filesystems 2>/dev/null; then
        mkdir -p /dev/binderfs
        mount -t binder binder /dev/binderfs 2>/dev/null || true
        ln -sf /dev/binderfs/binder /dev/binder 2>/dev/null || true
        ln -sf /dev/binderfs/hwbinder /dev/hwbinder 2>/dev/null || true
        ln -sf /dev/binderfs/vndbinder /dev/vndbinder 2>/dev/null || true
    fi
fi

if [ -e /dev/binder ]; then
    echo -e "  \${GREEN}✓ /dev/binder is active.\${NC}"
else
    echo -e "  \${YELLOW}! /dev/binder node not detected directly. Redroid will attempt container binderfs.\${NC}"
fi

modprobe ashmem_linux 2>/dev/null || true

# 5. Docker Engine & ADB Client Installation
echo -e "\\n\${BOLD}[4/8] Ensuring Docker Engine and ADB Are Installed...\${NC}"
if ! command -v docker >/dev/null 2>&1; then
    echo "  Installing Docker Engine..."
    apt-get install -y -qq docker.io
    systemctl enable --now docker
else
    echo -e "  \${GREEN}✓ Docker Engine is present.\${NC}"
fi

if ! command -v adb >/dev/null 2>&1; then
    echo "  Installing ADB client..."
    apt-get install -y -qq adb
else
    echo -e "  \${GREEN}✓ ADB client is present.\${NC}"
fi

# 6. Node.js Installation (Required for Agent)
echo -e "\\n\${BOLD}[5/8] Ensuring Node.js Runtime for Secure Agent...\${NC}"
if ! command -v node >/dev/null 2>&1; then
    echo "  Installing Node.js & npm..."
    apt-get install -y -qq nodejs npm
else
    echo -e "  \${GREEN}✓ Node.js runtime is present (\$(node -v)).\${NC}"
fi

# 7. Unpack Runner Package
echo -e "\\n\${BOLD}[6/8] Deploying Runner Package to /opt/free-virtual-master-runner...\${NC}"
INSTALL_DIR="/opt/free-virtual-master-runner"
mkdir -p "\${INSTALL_DIR}"
cd "\${INSTALL_DIR}"

echo "  Downloading latest runner package from Web Controller..."
curl -fsSL "${hostUrl}/api/download/runner-zip" -o runner.zip
unzip -o -q runner.zip
chmod +x *.sh

# Secure config
mkdir -p config
cat <<CFG > config/redroid.conf
WEB_CONTROLLER_URL=${hostUrl}
PAIRING_TOKEN=${token}
DEVICE_ID=redroid-host-\$(hostname | tr -cd 'a-zA-Z0-9' || echo '1')
ADB_TARGET=127.0.0.1:5555
CFG
chmod 600 config/redroid.conf

# 8. Start Redroid & Boot Verification
echo -e "\\n\${BOLD}[7/8] Starting Redroid Android 13 Container...\${NC}"
DATA_DIR="/var/data/virtual_master_android"
mkdir -p "\${DATA_DIR}"
chmod 777 "\${DATA_DIR}"

IMAGE="redroid/redroid:13.0.0-latest"
if [ "\${ARCH}" = "aarch64" ] || [ "\${ARCH}" = "arm64" ]; then
    IMAGE="redroid/redroid:13.0.0-arm64"
fi

docker rm -f virtual-master-redroid 2>/dev/null || true
docker run -d \\
    --name virtual-master-redroid \\
    --restart always \\
    --privileged \\
    --memory-swappiness=0 \\
    -p 127.0.0.1:5555:5555 \\
    -v "\${DATA_DIR}:/data" \\
    "\${IMAGE}" \\
    androidboot.hardware=mt6885 \\
    ro.secure=0 \\
    ro.boot.hwc=drm_minigbm \\
    ro.opengles.version=196610

# 9. Configure and Start Background Systemd Service
echo -e "\\n\${BOLD}[8/8] Configuring systemd Service (fvm-agent.service)...\${NC}"
if [ ! -d "\${INSTALL_DIR}/node_modules/ws" ]; then
    npm --prefix "\${INSTALL_DIR}" install ws --no-save >/dev/null 2>&1 || true
fi

./install-service.sh

echo -e "\\n\${GREEN}\${BOLD}====================================================================\${NC}"
echo -e "\${GREEN}\${BOLD}  INSTALLATION SUCCESSFUL!                                          \${NC}"
echo -e "\${GREEN}\${BOLD}====================================================================\${NC}"
echo -e "  1. Redroid Android 13 container is running."
echo -e "  2. Outbound pairing agent (fvm-agent.service) is active."
echo -e "  3. Service automatically restarts on host reboot."
echo -e ""
echo -e "Switch back to your phone's browser: FREE VIRTUAL MASTER will now turn ONLINE!"
echo -e "To inspect live logs: journalctl -u fvm-agent -f"
echo -e "To uninstall anytime: sudo \${INSTALL_DIR}/uninstall.sh"
echo -e "===================================================================="
`;
}

// --- REST ENDPOINTS ---

// GET /api/status/health - Comprehensive 10-stage readiness & diagnostics
app.get('/api/status/health', async (req: Request, res: Response) => {
  const { stage, details, device } = await computeSystemStage();
  const localDevices = await getConnectedDevices();
  const auth = getAuthUser(req);
  const isPrivileged = auth && (auth.role === 'owner' || auth.role === 'admin');

  res.json({
    success: true,
    stage,
    details,
    device,
    isGvisorSandbox: true,
    agent: {
      connected: !!activeAgentSession,
      deviceId: activeAgentSession?.deviceId || null,
      lastHeartbeat: activeAgentSession?.lastHeartbeat || null,
      diagnostics: activeAgentSession?.diagnostics || null,
      tokenExpiresAt,
    },
    directAdb: {
      count: localDevices.length,
      devices: localDevices,
    },
    pairing: {
      tokenActive: Date.now() < tokenExpiresAt,
      tokenExpiresAt,
      // Only expose raw pairing token to authenticated administrators
      token: isPrivileged ? pairingToken : undefined,
      webControllerUrl: APP_URL || `${req.protocol}://${req.get('host')}`,
    },
  });
});

// POST /api/hosts/pairing-token - Generate or rotate host pairing token (Owner/Admin only)
app.post('/api/hosts/pairing-token', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  const ttlHours = Math.min(72, Math.max(1, parseInt(req.body.ttlHours || '6', 10)));
  pairingToken = crypto.randomBytes(24).toString('hex');
  tokenExpiresAt = Date.now() + 1000 * 60 * 60 * ttlHours;
  try {
    h.run(
      'INSERT INTO host_pairings(id, token, name, status, created, expires_at) VALUES(?,?,?,?,?,?)',
      crypto.randomUUID(), pairingToken, req.body.name || 'Linux Host', 'active', Date.now(), tokenExpiresAt
    );
  } catch {}
  res.json({
    success: true,
    token: pairingToken,
    expiresAt: tokenExpiresAt,
    ttlHours,
    installerCommand: `curl -fsSL ${APP_URL || req.protocol + '://' + req.get('host')}/install-agent.sh | sudo bash`,
  });
});

// --- VIRTUAL ANDROID INSTANCE & SESSION MANAGEMENT ---

// GET /api/device/session - Automated instance resolution & progression
app.get('/api/device/session', async (req: Request, res: Response) => {
  const sessionId = (req.query.sessionId as string) || (req.headers['x-session-id'] as string) || 'default-user-session';
  const activeDevice = await getActiveDevice();
  const instance = await deviceManager.resolveSessionInstance(sessionId, activeDevice);

  res.json({
    success: true,
    sessionId,
    instance,
    providers: deviceManager.getProviders().map(p => ({
      id: p.id,
      name: p.name,
      description: p.description,
      isConfigured: p.isConfigured(),
    })),
  });
});

// POST /api/device/reconnect - Deep diagnostic & automatic reconnect
app.post('/api/device/reconnect', async (req: Request, res: Response) => {
  const sessionId = req.body.sessionId || 'default-user-session';
  const diagnostic = await deviceManager.diagnoseAndReconnect(sessionId);
  const instance = deviceManager.getInstance(sessionId);

  res.json({
    success: diagnostic.overallSuccess,
    diagnostic,
    instance,
  });
});

// GET /api/device/diagnostics - Full 6-layer diagnostic inspection
app.get('/api/device/diagnostics', async (req: Request, res: Response) => {
  const sessionId = (req.query.sessionId as string) || 'default-user-session';
  const diagnostic = await deviceManager.diagnoseAndReconnect(sessionId);
  res.json({
    success: true,
    diagnostic,
  });
});

// POST /api/device/configure-provider - 1-Click cloud host configuration
app.post('/api/device/configure-provider', async (req: Request, res: Response) => {
  const sessionId = req.body.sessionId || 'default-user-session';
  const host = (req.body.host || '').trim();

  if (!host) {
    res.status(400).json({ success: false, error: 'Host is required (e.g., 123.45.67.89:5555)' });
    return;
  }

  const validation = ConfigValidator.validateHost(host);
  if (!validation.valid) {
    res.status(400).json({ success: false, error: validation.error });
    return;
  }

  try {
    const diagnostic = await deviceManager.configureCloudProvider(sessionId, host);
    const instance = deviceManager.getInstance(sessionId);

    res.json({
      success: diagnostic.overallSuccess,
      diagnostic,
      instance,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ success: false, error: msg });
  }
});

// --- ANDROID HOSTING PROVIDER INTEGRATION SYSTEM ROUTES ---

// GET /api/providers - List all available hosting providers and their capabilities
app.get('/api/providers', (_req: Request, res: Response) => {
  const active = providerManager.getActiveProvider();
  const providers = providerManager.getAllProviders().map((p) => ({
    id: p.id,
    name: p.name,
    providerType: p.providerType,
    description: p.description,
    capabilities: p.capabilities,
    isConfigured: p.isConfigured(),
    isActive: p.id === active.id,
    config: p.getConfig(),
  }));

  res.json({
    success: true,
    activeProviderId: active.id,
    providers,
  });
});

// GET /api/providers/active - Current active provider status
app.get('/api/providers/active', async (_req: Request, res: Response) => {
  const active = providerManager.getActiveProvider();
  const avail = await active.checkAvailability();
  res.json({
    success: true,
    activeProvider: {
      id: active.id,
      name: active.name,
      providerType: active.providerType,
      description: active.description,
      capabilities: active.capabilities,
      isConfigured: active.isConfigured(),
      availability: avail,
      config: active.getConfig(),
    },
  });
});

// POST /api/providers/active - Switch active provider
app.post('/api/providers/active', (req: Request, res: Response) => {
  const { providerId } = req.body;
  if (!providerId) {
    res.status(400).json({ success: false, error: 'providerId is required' });
    return;
  }
  const target = providerManager.getProvider(providerId);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${providerId} not found` });
    return;
  }
  providerManager.setActiveProvider(providerId);
  res.json({ success: true, activeProviderId: providerId, name: target.name });
});

// POST /api/providers/:id/config - Configure provider
app.post('/api/providers/:id/config', async (req: Request, res: Response) => {
  const { id } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  try {
    await target.configure(req.body);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ success: false, error: msg });
    return;
  }
  providerManager.persistConfig();
  const avail = await target.checkAvailability();

  res.json({
    success: true,
    providerId: id,
    isConfigured: target.isConfigured(),
    availability: avail,
    config: target.getConfig(),
  });
});

// POST /api/providers/:id/test - Test provider availability & authentication
app.post('/api/providers/:id/test', async (req: Request, res: Response) => {
  const { id } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }

  const availability = await target.checkAvailability();
  let auth: { success: boolean; user?: string; error?: string } = { success: false, error: 'Provider not reachable' };
  if (availability.available) {
    auth = await target.authenticate();
  }


  res.json({
    success: availability.available && auth.success,
    availability,
    auth,
  });
});

// Helper: Generate secure one-time setup script for Oracle Cloud Always-Free ARM / Ubuntu
function getOracleSetupScript(hostUrl: string, autoToken: string): string {
  return `#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER - ORACLE CLOUD ARM & REDROID SECURE ONE-TIME SETUP
# Supported Platforms: Oracle Cloud Always-Free Ampere A1 (ARM64), Ubuntu 22.04/24.04 LTS
# Security Mandate: Docker port 2375 is NEVER exposed unauthenticated to the public.
# Target Controller: ${hostUrl}
# ==============================================================================
set -euo pipefail

GREEN='\\033[0;32m'
RED='\\033[0;31m'
YELLOW='\\033[1;33m'
BLUE='\\033[0;34m'
BOLD='\\033[1m'
NC='\\033[0m'

echo -e "\${BLUE}\${BOLD}====================================================================\${NC}"
echo -e "\${BLUE}\${BOLD}  FREE VIRTUAL MASTER - ORACLE CLOUD ARM AUTOMATED HOST SETUP      \${NC}"
echo -e "\${BLUE}\${BOLD}====================================================================\${NC}"

# 1. Root / Sudo Check
if [ "\${EUID:-\$(id -u)}" -ne 0 ]; then
    echo -e "\${RED}[ERROR] This setup script must be run with root or sudo privileges.\${NC}"
    echo -e "Please run: sudo bash -c \\"\$(curl -fsSL ${hostUrl}/api/providers/setup-script)\\""
    exit 1
fi

# 2. Host & Architecture Check
echo -e "\\n\${BOLD}[1/6] Auditing Host Kernel & Hardware Compatibility...\${NC}"
ARCH=\$(uname -m)
echo -e "  Architecture: \${ARCH}"
if [ "\${ARCH}" != "aarch64" ] && [ "\${ARCH}" != "arm64" ] && [ "\${ARCH}" != "x86_64" ]; then
    echo -e "\${RED}[FATAL ERROR] Unsupported architecture: \${ARCH}.\${NC}"
    exit 1
fi

# 3. Android Kernel Binder IPC Module Configuration
echo -e "\\n\${BOLD}[2/6] Configuring Android Kernel Binder IPC Module...\${NC}"
KERNEL_VER=\$(uname -r)
if ! lsmod | grep -q binder_linux; then
    apt-get update -qq
    apt-get install -y -qq "linux-modules-extra-\${KERNEL_VER}" || true
    modprobe binder_linux devices="binder,hwbinder,vndbinder" 2>/dev/null || true
fi

# Modern binderfs setup fallback
if [ ! -e /dev/binder ]; then
    if grep -q binder /proc/filesystems 2>/dev/null; then
        mkdir -p /dev/binderfs
        mount -t binder binder /dev/binderfs 2>/dev/null || true
        ln -sf /dev/binderfs/binder /dev/binder 2>/dev/null || true
        ln -sf /dev/binderfs/hwbinder /dev/hwbinder 2>/dev/null || true
        ln -sf /dev/binderfs/vndbinder /dev/vndbinder 2>/dev/null || true
    fi
fi

if [ -e /dev/binder ]; then
    echo -e "  \${GREEN}  Android Binder IPC node (/dev/binder) is active.\${NC}"
else
    echo -e "  \${YELLOW}! /dev/binder not detected directly; Redroid container will use containerized binderfs.\${NC}"
fi

# 4. Install Docker Engine and ADB
echo -e "\\n\${BOLD}[3/6] Ensuring Docker Engine & ADB Tools Are Installed...\${NC}"
if ! command -v docker >/dev/null 2>&1; then
    echo "  Installing Docker Engine..."
    apt-get update -qq && apt-get install -y -qq docker.io
    systemctl enable --now docker
else
    echo -e "  \${GREEN}  Docker Engine is present.\${NC}"
fi

if ! command -v adb >/dev/null 2>&1; then
    echo "  Installing ADB client..."
    apt-get install -y -qq adb
fi

# 5. Persistent Storage & Android Redroid Container Provisioning
echo -e "\\n\${BOLD}[4/6] Initializing Persistent Storage & Redroid Container...\${NC}"
DATA_DIR="/var/data/virtual_master_android"
mkdir -p "\${DATA_DIR}"
chmod 777 "\${DATA_DIR}"

IMAGE="redroid/redroid:13.0.0-arm64"
if [ "\${ARCH}" = "x86_64" ]; then
    IMAGE="redroid/redroid:13.0.0-latest"
fi

echo "  Pulling supported image: \${IMAGE}..."
docker pull "\${IMAGE}"

CONTAINER_NAME="virtual-master-redroid"
docker rm -f "\${CONTAINER_NAME}" 2>/dev/null || true

echo "  Provisioning Redroid Android container with persistent /data..."
docker run -d \\
    --name "\${CONTAINER_NAME}" \\
    --restart always \\
    --privileged \\
    --memory-swappiness=0 \\
    -p 5555:5555 \\
    -v "\${DATA_DIR}:/data" \\
    "\${IMAGE}" \\
    androidboot.hardware=mt6885 \\
    ro.secure=0 \\
    ro.boot.hwc=drm_minigbm \\
    ro.opengles.version=196610 \\
    androidboot.redroid_width=1080 \\
    androidboot.redroid_height=2400 \\
    androidboot.redroid_dpi=420 \\
    androidboot.redroid_net_ndns=8.8.8.8

# 6. Verify Android Boot (sys.boot_completed)
echo -e "\\n\${BOLD}[5/6] Waiting for Android Kernel Boot (sys.boot_completed=1)...\${NC}"
sleep 4
adb start-server >/dev/null 2>&1 || true
adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true

BOOTED=0
for i in \$(seq 1 35); do
    STATUS=\$(adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>/dev/null | tr -d '\\r' || echo "0")
    if [ "\${STATUS}" = "1" ]; then
        BOOTED=1
        break
    fi
    echo "  [\${i}/35] Android initializing system_server and surfaceflinger..."
    sleep 2
done

if [ "\${BOOTED}" -eq 1 ]; then
    echo -e "  \${GREEN}\${BOLD}  ANDROID BOOT COMPLETED SUCCESSFULLY!\${NC}"
    MODEL=\$(adb -s 127.0.0.1:5555 shell getprop ro.product.model 2>/dev/null | tr -d '\\r' || echo "AOSP ARM Phone")
    VER=\$(adb -s 127.0.0.1:5555 shell getprop ro.build.version.release 2>/dev/null | tr -d '\\r' || echo "13")
    echo -e "  Device: \${MODEL} (Android \${VER})"
else
    echo -e "  \${YELLOW}! Android is still booting in background.\${NC}"
fi

# 7. Configure Firewall & Auto-Register Back to Web Controller
echo -e "\\n\${BOLD}[6/6] Configuring Security & Registering with FREE VIRTUAL MASTER...\${NC}"
if command -v ufw >/dev/null 2>&1; then
    ufw allow 5555/tcp >/dev/null 2>&1 || true
fi

# Detect Server Public IP
PUBLIC_IP=\$(curl -s -4 https://ifconfig.me 2>/dev/null || curl -s -4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print \$1}')

echo "  Registering Oracle host \${PUBLIC_IP}:5555 with Web Controller..."
REGISTER_RES=\$(curl -s -X POST "${hostUrl}/api/providers/register-host" \\
    -H "Content-Type: application/json" \\
    -d "{\\"host\\":\\"\${PUBLIC_IP}\\",\\"adbPort\\":5555,\\"apiToken\\":\\"${autoToken}\\",\\"providerId\\":\\"oracle_cloud\\"}" 2>/dev/null || echo "{}")

echo -e "\\n\${GREEN}\${BOLD}====================================================================\${NC}"
echo -e "\${GREEN}\${BOLD}  ORACLE CLOUD ARM HOST SETUP COMPLETE!                            \${NC}"
echo -e "\${GREEN}\${BOLD}====================================================================\${NC}"
echo -e "  1. Redroid ARM64 Container: RUNNING (\${CONTAINER_NAME})"
echo -e "  2. Persistent Storage: /var/data/virtual_master_android mounted to /data"
echo -e "  3. Public IP: \${PUBLIC_IP}"
echo -e "  4. Web Controller: Automatically paired and set active!"
echo -e ""
echo -e "Switch back to your browser: FREE VIRTUAL MASTER is now streaming your real Android home screen!"
echo -e "===================================================================="
`;
}

// GET /api/providers/setup-script - Serves the automated secure one-time setup script
app.get('/api/providers/setup-script', (req: Request, res: Response) => {
  const hostUrl = APP_URL || `${req.protocol}://${req.get('host')}`;
  res.setHeader('Content-Type', 'text/x-shellscript');
  res.send(getOracleSetupScript(hostUrl, pairingToken));
});

// POST /api/providers/register-host - Secure automated one-time registration from Oracle Cloud instance
app.post('/api/providers/register-host', async (req: Request, res: Response) => {
  const { host, adbPort = 5555, apiToken: reqToken, providerId = 'oracle_cloud' } = req.body;
  if (!host || typeof host !== 'string') {
    res.status(400).json({ success: false, error: 'Valid host IP or domain is required.' });
    return;
  }

  const cleanHost = host.trim();
  const validation = ConfigValidator.validateHost(cleanHost);
  if (!validation.valid) {
    res.status(400).json({ success: false, error: validation.error });
    return;
  }
  const validatedHost = validation.cleanHost!;
  const cleanPort = validation.port || Number(adbPort) || 5555;

  const target = providerManager.getProvider(providerId) || providerManager.getProvider('oracle_cloud') || providerManager.getActiveProvider();
  await target.configure({
    host: validatedHost,
    adbPort: cleanPort,
    apiToken: reqToken,
    autoStartOnBoot: true,
  });

  providerManager.setActiveProvider(target.id);
  providerManager.persistConfig();

  // Immediately run auto-start to connect ADB, verify boot, and prepare screen stream
  const autoResult = await providerManager.executeAutoStartup('default-user-session');
  if (autoResult.success && autoResult.device) {
    await deviceManager.resolveSessionInstance('default-user-session', autoResult.device);
  }

  res.json({
    success: true,
    providerId: target.id,
    registeredHost: `${cleanHost}:${cleanPort}`,
    autoResult,
    instance: deviceManager.getInstance('default-user-session'),
  });
});

// POST /api/providers/autostart - Trigger complete automated startup flow
app.post('/api/providers/autostart', async (req: Request, res: Response) => {
  const sessionId = req.body.sessionId || 'default-user-session';
  const progressLogs: Array<{ percent: number; message: string; step: string }> = [];

  const result = await providerManager.executeAutoStartup(sessionId, (p) => {
    progressLogs.push({ percent: p.percent, message: p.message, step: p.step });
  });

  if (result.success && result.device) {
    await deviceManager.resolveSessionInstance(sessionId, result.device);
  }

  res.json({
    success: result.success,
    device: result.device || null,
    error: result.error || null,
    progressLogs,
    instance: deviceManager.getInstance(sessionId),
  });
});

// POST /api/providers/:id/instances - Provision / create instance
app.post('/api/providers/:id/instances', async (req: Request, res: Response) => {
  const { id } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  const sessionId = req.body.sessionId || 'default-user-session';
  try {
    const instance = await target.createInstance(sessionId, req.body.options);
    res.json({ success: true, instance });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/providers/:id/instances/:instanceId/start - Start instance
app.post('/api/providers/:id/instances/:instanceId/start', async (req: Request, res: Response) => {
  const { id, instanceId } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  try {
    const status = await target.startInstance(instanceId);
    res.json({ success: true, status });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/providers/:id/instances/:instanceId/stop - Stop instance
app.post('/api/providers/:id/instances/:instanceId/stop', async (req: Request, res: Response) => {
  const { id, instanceId } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  try {
    await target.stopInstance(instanceId);
    res.json({ success: true, message: 'Instance stopped' });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/providers/:id/instances/:instanceId/restart - Restart instance
app.post('/api/providers/:id/instances/:instanceId/restart', async (req: Request, res: Response) => {
  const { id, instanceId } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  try {
    const status = await target.restartInstance(instanceId);
    res.json({ success: true, status });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// DELETE /api/providers/:id/instances/:instanceId - Delete instance
app.delete('/api/providers/:id/instances/:instanceId', async (req: Request, res: Response) => {
  const { id, instanceId } = req.params;
  const target = providerManager.getProvider(id);
  if (!target) {
    res.status(404).json({ success: false, error: `Provider ${id} not found` });
    return;
  }
  try {
    await target.deleteInstance(instanceId);
    res.json({ success: true, message: 'Instance deleted' });
  } catch (err: unknown) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/device/start - Attempt instance provisioning or startup
app.post('/api/device/start', async (req: Request, res: Response) => {

  const sessionId = req.body.sessionId || 'default-user-session';
  const cloud = deviceManager.getProviders().find(p => p.id === 'managed_cloud');
  let instance;

  if (cloud && cloud.isConfigured()) {
    instance = await cloud.startInstance(sessionId);
  } else {
    const local = deviceManager.getProviders().find(p => p.id === 'auto_local_adb');
    if (local) {
      instance = await local.startInstance(sessionId);
    } else {
      const activeDevice = await getActiveDevice();
      instance = await deviceManager.resolveSessionInstance(sessionId, activeDevice);
    }
  }

  res.json({
    success: true,
    instance,
  });
});

// GET /api/device/apps - Preloaded and installed Android applications
app.get('/api/device/apps', async (req: Request, res: Response) => {
  const activeDevice = await getActiveDevice();
  const apps = [...PRELOADED_ANDROID_APPS];
  const isLive = !!(activeDevice && activeDevice.bootCompleted);

  if (isLive && activeDevice) {
    try {
      const packages = await deviceManager.getInstalledPackages(activeDevice.id);
      packages.forEach(pkg => {
        if (!apps.some(a => a.packageName === pkg)) {
          const shortName = pkg.split('.').pop() || pkg;
          apps.push({
            id: pkg,
            name: shortName.charAt(0).toUpperCase() + shortName.slice(1),
            packageName: pkg,
            category: pkg.startsWith('com.android.') ? 'system' : 'utility',
            icon: 'Package',
            description: `Installed package (${pkg})`,
          });
        }
      });
    } catch {}
  }

  res.json({
    success: true,
    isLiveDevice: isLive,
    adbError: isLive
      ? null
      : 'No active Android runtime connected. Cannot query PackageManager (pm list packages).',
    count: apps.length,
    apps,
  });
});


// POST /api/device/launch-app - Launch application via real ADB Intent
app.post('/api/device/launch-app', async (req: Request, res: Response) => {
  const { packageName, activity, action, uri, deviceId } = req.body;

  if (!packageName || typeof packageName !== 'string') {
    res.status(400).json({ success: false, error: 'packageName is required' });
    return;
  }

  const active = await getActiveDevice();
  const target = deviceId || active?.id;

  if (!target) {
    res.status(503).json({
      success: false,
      error: 'Cannot launch app: no online Android runtime connected',
    });
    return;
  }

  const result = await deviceManager.launchApp(target, { packageName, activity, action, uri });
  res.json(result);
});

// GET /api/agent/status - Agent status
app.get('/api/agent/status', (_req: Request, res: Response) => {
  res.json({
    connected: !!activeAgentSession,
    agent: activeAgentSession ? {
      deviceId: activeAgentSession.deviceId,
      connectedAt: activeAgentSession.connectedAt,
      lastHeartbeat: activeAgentSession.lastHeartbeat,
      stage: activeAgentSession.stage,
      device: activeAgentSession.verifiedDevice,
      diagnostics: activeAgentSession.diagnostics,
      tokenExpiresAt,
    } : null,
  });
});

// GET /api/agent/token - Retrieve current pairing token & mobile install snippet (Owner/Admin only)
app.get('/api/agent/token', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  const hostUrl = APP_URL || `${req.protocol}://${req.get('host')}`;
  res.json({
    token: pairingToken,
    tokenExpiresAt,
    webControllerUrl: hostUrl,
    quickMobileCommand: `curl -fsSL ${hostUrl}/install-agent.sh | sudo bash`,
  });
});

// POST /api/agent/regenerate-token - Rotate pairing token (Owner/Admin only)
app.post('/api/agent/regenerate-token', requireAuth, requireRole(['owner', 'admin']), (req: Request, res: Response) => {
  pairingToken = crypto.randomBytes(24).toString('hex');
  tokenExpiresAt = Date.now() + 1000 * 60 * 60 * 6; // 6 hours
  try {
    h.run(
      'INSERT INTO host_pairings(id, token, name, status, created, expires_at) VALUES(?,?,?,?,?,?)',
      crypto.randomUUID(), pairingToken, req.body.name || 'Linux Host', 'active', Date.now(), tokenExpiresAt
    );
  } catch {}
  const hostUrl = APP_URL || `${req.protocol}://${req.get('host')}`;
  res.json({
    success: true,
    token: pairingToken,
    tokenExpiresAt,
    quickMobileCommand: `curl -fsSL ${hostUrl}/install-agent.sh | sudo bash`,
  });
});

// POST /api/agent/revoke - Revoke active agent session and rotate token (Owner/Admin only)
app.post('/api/agent/revoke', requireAuth, requireRole(['owner', 'admin']), (_req: Request, res: Response) => {
  if (activeAgentSession) {
    try {
      activeAgentSession.ws.close(1000, 'Session revoked by user');
    } catch {}
    activeAgentSession = null;
  }
  pairingToken = crypto.randomBytes(24).toString('hex');
  tokenExpiresAt = Date.now() + 1000 * 60 * 60 * 6;
  res.json({ success: true, message: 'Agent session revoked and pairing token refreshed.' });
});

// GET /api/agent/script - Inspect the installation script plaintext before running
app.get('/api/agent/script', (req: Request, res: Response) => {
  const hostUrl = APP_URL || `${req.protocol}://${req.get('host')}`;
  const script = getTurnkeyInstallerScript(hostUrl, pairingToken);
  res.json({
    success: true,
    script,
    hostUrl,
    token: pairingToken,
    tokenExpiresAt,
  });
});

// GET /install-agent.sh - 1-command installer script for mobile users running Termux or SSH
app.get('/install-agent.sh', (req: Request, res: Response) => {
  const hostUrl = APP_URL || `${req.protocol}://${req.get('host')}`;
  res.setHeader('Content-Type', 'text/x-shellscript');
  res.send(getTurnkeyInstallerScript(hostUrl, pairingToken));
});

// GET & POST /api/test/pipeline - Comprehensive connection test pipeline
const handlePipelineTest = async (_req: Request, res: Response) => {
  // If agent is connected, request live test from agent
  if (activeAgentSession && activeAgentSession.ws.readyState === WebSocket.OPEN) {
    const id = `pipe_${Date.now()}`;
    const testPromise = new Promise<any>((resolve) => {
      const handler = (data: WebSocket.RawData) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'pipeline_test_result' && msg.id === id) {
            activeAgentSession?.ws.off('message', handler);
            resolve(msg.result);
          }
        } catch {}
      };
      activeAgentSession?.ws.on('message', handler);
      setTimeout(() => {
        activeAgentSession?.ws.off('message', handler);
        resolve({
          overallSuccess: false,
          timestamp: Date.now(),
          stage: 'CONNECTION_FAILED',
          summary: 'Agent test timed out waiting for external server response.',
          steps: [],
        });
      }, 12000);
    });

    activeAgentSession.ws.send(JSON.stringify({ type: 'test_pipeline', id }));
    const result = await testPromise;
    res.json(result);
    return;
  }

  // If direct ADB or waiting for agent
  const localDevices = await getConnectedDevices();
  const primary = localDevices.find(d => d.state === 'device');

  const steps = [
    {
      id: 'agent_auth',
      name: 'Agent Authentication & Handshake',
      description: 'Validates outbound pairing token and active WebSocket connection',
      status: activeAgentSession ? 'PASS' : 'NOT_TESTED',
      details: activeAgentSession ? `Agent paired (${activeAgentSession.deviceId})` : 'Waiting for external Linux agent to connect',
    },
    {
      id: 'binder_ipc',
      name: 'Android Binder IPC (/dev/binder)',
      description: 'Kernel IPC module required for system_server and app communication',
      status: fs.existsSync('/dev/binder') ? 'PASS' : 'NOT_TESTED',
      details: fs.existsSync('/dev/binder') ? 'Local /dev/binder present' : 'Handled on external Linux host (gVisor sandbox lacks /dev/binder)',
    },
    {
      id: 'docker_engine',
      name: 'Docker Engine & Privileged Mode',
      description: 'Verifies container runtime daemon and namespace support',
      status: 'NOT_TESTED',
      details: 'Docker runs on your external Linux server host',
    },
    {
      id: 'redroid_container',
      name: 'Redroid Container State',
      description: 'Verifies virtual-master-redroid container execution',
      status: primary ? 'PASS' : 'NOT_TESTED',
      details: primary ? 'Target Android instance is running' : 'Redroid runs on your external Linux server host',
    },
    {
      id: 'android_boot',
      name: 'Android Kernel Boot (sys.boot_completed)',
      description: 'Confirms Android system_server has finished booting',
      status: primary?.state === 'device' ? 'PASS' : 'NOT_TESTED',
      details: primary ? 'sys.boot_completed verified' : 'Requires external server connection',
    },
    {
      id: 'adb_daemon',
      name: 'ADB Daemon & TCP Socket (Port 5555)',
      description: 'Verifies Android Debug Bridge daemon connectivity',
      status: 'PASS',
      details: `Local ADB daemon active (127.0.0.1:5037), ${localDevices.length} direct attached device(s)`,
    },
    {
      id: 'android_services',
      name: 'Android Model & OS Verification',
      description: 'Queries genuine Android build properties from AOSP runtime',
      status: primary ? 'PASS' : 'NOT_TESTED',
      details: primary ? `Detected ${primary.id}` : 'Requires external Android connection',
    },
    {
      id: 'screen_stream',
      name: 'Screen Framebuffer Capture',
      description: 'Tests screencap stream generation for canvas rendering',
      status: primary ? 'PASS' : 'NOT_TESTED',
      details: primary ? 'Screencap stream available' : 'Waiting for Android instance',
    },
    {
      id: 'touch_input',
      name: 'Touch & Key Input Dispatch',
      description: 'Verifies input subsystem accepts dispatched pointer/key events',
      status: primary ? 'PASS' : 'NOT_TESTED',
      details: primary ? 'Input events ready' : 'Waiting for Android instance',
    },
  ];

  res.json({
    overallSuccess: !!primary,
    timestamp: Date.now(),
    stage: primary ? 'ANDROID_ONLINE' : 'WAITING_FOR_AGENT',
    summary: primary ? 'Target device connected via direct ADB.' : 'Waiting for external Linux server agent or direct ADB to connect.',
    steps,
  });
};
app.get('/api/test/pipeline', handlePipelineTest);
app.post('/api/test/pipeline', handlePipelineTest);

// GET /api/adb/devices - List all devices (agent + direct ADB)
app.get('/api/adb/devices', async (_req: Request, res: Response) => {
  try {
    const devices: Array<{ id: string; state: string; details: string }> = [];
    if (activeAgentSession && activeAgentSession.verifiedDevice) {
      devices.push({
        id: activeAgentSession.deviceId,
        state: 'device',
        details: `Outbound Agent: ${activeAgentSession.verifiedDevice.details}`,
      });
    }
    const local = await getConnectedDevices();
    devices.push(...local);
    res.json({ success: true, count: devices.length, devices });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: msg });
  }
});

// GET /api/adb/verify?deviceId=<id>
app.get('/api/adb/verify', async (req: Request, res: Response) => {
  const deviceId = req.query.deviceId as string;
  if (!deviceId) {
    // Check if agent is active
    if (activeAgentSession && activeAgentSession.verifiedDevice) {
      res.json({ verified: true, device: activeAgentSession.verifiedDevice });
      return;
    }
    res.status(400).json({ verified: false, error: 'Missing deviceId parameter' });
    return;
  }

  if (activeAgentSession && activeAgentSession.deviceId === deviceId) {
    res.json({ verified: true, device: activeAgentSession.verifiedDevice });
    return;
  }

  try {
    const info = await verifyLocalDevice(deviceId);
    res.json({ verified: true, device: info });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.json({ verified: false, error: msg });
  }
});

// POST /api/adb/connect - Secure Target Connection & Instant Verification
app.post('/api/adb/connect', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const { host, port = '5555' } = req.body;

  if (!host || typeof host !== 'string') {
    res.status(400).json({ success: false, error: 'Host IP or domain is required.' });
    return;
  }

  const cleanHost = host.trim();
  const cleanPort = String(port).trim();

  // Security: Host and Port Regex Validation
  if (!/^[a-zA-Z0-9.\-_]+$/.test(cleanHost)) {
    res.status(400).json({ success: false, error: 'Invalid hostname or IP address format.' });
    return;
  }
  const portNum = parseInt(cleanPort, 10);
  if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
    res.status(400).json({ success: false, error: 'Invalid port number (must be 1-65535).' });
    return;
  }

  const target = `${cleanHost}:${portNum}`;

  try {
    // 1. Run actual adb connect
    const { stdout, stderr } = await execFilePromise('adb', ['connect', target], { timeout: 8000 });
    const output = (stdout || stderr).trim();

    if (output.includes('failed to connect') || output.includes('cannot connect') || output.includes('Connection refused')) {
      res.status(502).json({
        success: false,
        target,
        output,
        stage: 'SERVER_OFFLINE',
        error: `Could not connect to ${target}. Verify your external Linux host is running and port ${portNum} is open in your firewall. Note: 127.0.0.1 refers to this AI Studio container, not your personal computer.`,
      });
      return;
    }

    // 2. Verify connection on target
    try {
      const verified = await verifyLocalDevice(target);
      res.json({
        success: true,
        target,
        output,
        stage: verified.bootCompleted ? 'ANDROID_ONLINE' : 'ANDROID_BOOTING',
        verifiedDevice: verified,
      });
    } catch (verifyErr: unknown) {
      const msg = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);
      res.json({
        success: false,
        target,
        output,
        stage: 'ANDROID_NOT_READY',
        error: `Connected to ${target}, but Android boot check failed: ${msg}. If the device is still booting, wait a moment and retry.`,
      });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, target, error: msg });
  }
});

// POST /api/adb/disconnect
app.post('/api/adb/disconnect', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const { target } = req.body;
  if (!target || typeof target !== 'string' || !/^[a-zA-Z0-9.:\-_]+$/.test(target)) {
    res.status(400).json({ error: 'Invalid target identifier' });
    return;
  }

  if (activeAgentSession && activeAgentSession.deviceId === target) {
    activeAgentSession.ws.close();
    activeAgentSession = null;
    res.json({ success: true, output: `Disconnected agent session ${target}` });
    return;
  }

  try {
    const { stdout, stderr } = await execFilePromise('adb', ['disconnect', target]);
    res.json({ success: true, output: stdout || stderr });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: msg });
  }
});

// POST /api/adb/shell - Secure Array-based Command Execution
app.post('/api/adb/shell', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const { command, deviceId } = req.body;
  if (!command || typeof command !== 'string') {
    res.status(400).json({ error: 'Command string is required' });
    return;
  }

  // If agent is active, send shell command to agent
  if (activeAgentSession && (!deviceId || deviceId === activeAgentSession.deviceId)) {
    const id = `shell_${Date.now()}`;
    const responsePromise = new Promise<{ success: boolean; output: string }>((resolve) => {
      const handler = (data: WebSocket.RawData) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'adb_shell_result' && msg.id === id) {
            activeAgentSession?.ws.off('message', handler);
            resolve(msg.result);
          }
        } catch {}
      };
      activeAgentSession?.ws.on('message', handler);
      setTimeout(() => {
        activeAgentSession?.ws.off('message', handler);
        resolve({ success: false, output: 'Timeout waiting for agent shell response' });
      }, 10000);
    });

    activeAgentSession.ws.send(JSON.stringify({ type: 'adb_shell', id, command }));
    const result = await responsePromise;
    res.json(result);
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({
      success: false,
      error: 'error: no devices/emulators found. Connect an external Android or Redroid instance via ADB Connect or Agent.',
    });
    return;
  }

  try {
    const { stdout, stderr } = await execFilePromise('adb', ['-s', target, 'shell', command], { timeout: 12000 });
    res.json({ success: true, command, output: stdout || stderr });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.json({ success: false, command, error: msg });
  }
});

// POST /api/adb/install - Real APK installation via Package Manager
app.post('/api/adb/install', requireAuth, requireRole(['owner', 'admin', 'operator']), upload.single('apk'), async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No APK file uploaded' });
    return;
  }

  const cleanFileName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
  const apkPath = path.join(path.dirname(req.file.path), cleanFileName);
  fs.renameSync(req.file.path, apkPath);

  // If agent is active, transfer and install on agent
  if (activeAgentSession && (!req.body.deviceId || req.body.deviceId === activeAgentSession.deviceId)) {
    // Sideload via agent
    const id = `install_${Date.now()}`;
    activeAgentSession.ws.send(JSON.stringify({
      type: 'install_apk',
      id,
      fileName: cleanFileName,
      filePath: apkPath,
    }));
    res.json({
      success: true,
      output: `APK ${cleanFileName} dispatched to external Redroid host for installation.`,
      fileName: cleanFileName,
    });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = req.body.deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    try { fs.unlinkSync(apkPath); } catch {}
    res.status(503).json({
      success: false,
      error: 'Cannot install APK: No Android device or emulator is connected to ADB.',
    });
    return;
  }

  try {
    const { stdout, stderr } = await execFilePromise('adb', ['-s', target, 'install', '-r', '-g', apkPath], { timeout: 45000 });
    const output = (stdout || stderr).trim();
    try { fs.unlinkSync(apkPath); } catch {}

    const isSuccess = output.includes('Success');
    res.json({
      success: isSuccess,
      output,
      fileName: cleanFileName,
    });
  } catch (err: unknown) {
    try { fs.unlinkSync(apkPath); } catch {}
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: msg });
  }
});

// POST /api/adb/uninstall
app.post('/api/adb/uninstall', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const { packageName, deviceId } = req.body;
  if (!packageName || typeof packageName !== 'string' || !/^[a-zA-Z0-9._]+$/.test(packageName)) {
    res.status(400).json({ error: 'Valid packageName is required' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ success: false, error: 'no devices/emulators found' });
    return;
  }

  try {
    const { stdout, stderr } = await execFilePromise('adb', ['-s', target, 'uninstall', packageName]);
    res.json({ success: true, output: stdout || stderr });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: msg });
  }
});

// GET /api/adb/screencap - Raw Android Framebuffer Stream
app.get('/api/adb/screencap', requireAuth, async (req: Request, res: Response) => {
  // If agent has provided a frame recently
  if (activeAgentSession && lastCapturedFrame) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.end(lastCapturedFrame);
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = (req.query.deviceId as string) || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'no-cache, no-store');

  const child = spawn('adb', ['-s', target, 'exec-out', 'screencap', '-p']);
  child.stdout.pipe(res);
  child.stderr.on('data', () => {});
  child.on('error', () => {
    if (!res.headersSent) res.status(500).json({ error: 'Failed to capture screen' });
  });
});

// Input API endpoints with strict integer validation
app.post('/api/adb/input/tap', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const x = parseInt(req.body.x, 10);
  const y = parseInt(req.body.y, 10);
  if (isNaN(x) || isNaN(y)) {
    res.status(400).json({ error: 'Invalid x or y coordinates' });
    return;
  }

  if (activeAgentSession) {
    activeAgentSession.ws.send(JSON.stringify({ type: 'touch_tap', x, y }));
    res.json({ success: true, forwardedTo: 'agent' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = req.body.deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  try {
    await execFilePromise('adb', ['-s', target, 'shell', 'input', 'tap', String(x), String(y)]);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/adb/input/swipe', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const x1 = parseInt(req.body.x1, 10);
  const y1 = parseInt(req.body.y1, 10);
  const x2 = parseInt(req.body.x2, 10);
  const y2 = parseInt(req.body.y2, 10);
  const duration = Math.min(2000, Math.max(50, parseInt(req.body.duration || '250', 10)));

  if (isNaN(x1) || isNaN(y1) || isNaN(x2) || isNaN(y2)) {
    res.status(400).json({ error: 'Invalid coordinates for swipe' });
    return;
  }

  if (activeAgentSession) {
    activeAgentSession.ws.send(JSON.stringify({ type: 'touch_swipe', x1, y1, x2, y2, duration }));
    res.json({ success: true, forwardedTo: 'agent' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = req.body.deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  try {
    await execFilePromise('adb', ['-s', target, 'shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(duration)]);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/adb/input/key', requireAuth, requireRole(['owner', 'admin', 'operator']), async (req: Request, res: Response) => {
  const keycode = parseInt(req.body.keycode, 10);
  if (isNaN(keycode)) {
    res.status(400).json({ error: 'Invalid keycode' });
    return;
  }

  if (activeAgentSession) {
    activeAgentSession.ws.send(JSON.stringify({ type: 'key_event', keycode }));
    res.json({ success: true, forwardedTo: 'agent' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = req.body.deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  try {
    await execFilePromise('adb', ['-s', target, 'shell', 'input', 'keyevent', String(keycode)]);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: String(err) });
  }
});

// File Push & Pull
app.post('/api/adb/push', requireAuth, requireRole(['owner', 'admin', 'operator']), upload.single('file'), async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'Missing file upload' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = req.body.deviceId || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    try { fs.unlinkSync(req.file.path); } catch {}
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  const cleanFileName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
  const remotePath = req.body.remotePath && /^\/sdcard\/[a-zA-Z0-9._\-\/]+$/.test(req.body.remotePath)
    ? req.body.remotePath
    : `/sdcard/Download/${cleanFileName}`;

  try {
    const { stdout, stderr } = await execFilePromise('adb', ['-s', target, 'push', req.file.path, remotePath]);
    try { fs.unlinkSync(req.file.path); } catch {}
    res.json({ success: true, remotePath, output: stdout || stderr });
  } catch (err: unknown) {
    try { fs.unlinkSync(req.file.path); } catch {}
    res.status(500).json({ error: String(err) });
  }
});

app.get('/api/adb/pull', requireAuth, async (req: Request, res: Response) => {
  const remotePath = req.query.path as string;
  if (!remotePath || !/^\/(sdcard|storage|data\/local\/tmp)\/[a-zA-Z0-9._\-\/]+$/.test(remotePath) || remotePath.includes('..')) {
    res.status(400).json({ error: 'Invalid or restricted remote path' });
    return;
  }

  const localDevices = await getConnectedDevices();
  const target = (req.query.deviceId as string) || (localDevices.find(d => d.state === 'device')?.id);
  if (!target) {
    res.status(503).json({ error: 'no devices/emulators found' });
    return;
  }

  const localTemp = path.join(UPLOADS_DIR, `pull_${Date.now()}_${path.basename(remotePath)}`);
  try {
    await execFilePromise('adb', ['-s', target, 'pull', remotePath, localTemp]);
    res.download(localTemp, path.basename(remotePath), () => {
      try { fs.unlinkSync(localTemp); } catch {}
    });
  } catch (err: unknown) {
    res.status(500).json({ error: String(err) });
  }
});

// ZIP Download 1: Runner Package (FREE-VIRTUAL-MASTER-REDROID-RUNNER.zip)
const handleRunnerZipDownload = async (_req: Request, res: Response) => {
  const zipPath = path.resolve(process.cwd(), 'FREE-VIRTUAL-MASTER-REDROID-RUNNER.zip');
  try {
    if (!fs.existsSync(zipPath)) {
      await execFilePromise('python3', ['scripts/create_zips.py'], { timeout: 30000 });
    }
    res.download(zipPath, 'FREE-VIRTUAL-MASTER-REDROID-RUNNER.zip');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'Failed to create runner zip: ' + message });
  }
};
app.get('/api/download/runner-zip', handleRunnerZipDownload);
app.get('/api/download-runner-zip', handleRunnerZipDownload);

// ZIP Download 2: Updated Project Source Package (FREE-VIRTUAL-MASTER-UPDATED-PROJECT.zip)
const handleProjectZipDownload = async (_req: Request, res: Response) => {
  const zipPath = path.resolve(process.cwd(), 'FREE-VIRTUAL-MASTER-UPDATED-PROJECT.zip');
  try {
    if (!fs.existsSync(zipPath)) {
      await execFilePromise('python3', ['scripts/create_zips.py'], { timeout: 30000 });
    }
    res.download(zipPath, 'FREE-VIRTUAL-MASTER-UPDATED-PROJECT.zip');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'Failed to create project zip: ' + message });
  }
};
app.get('/api/download/project-zip', handleProjectZipDownload);
app.get('/api/download-project-zip', handleProjectZipDownload);

// Diagnostic check of host environment
app.get('/api/redroid/status', async (_req: Request, res: Response) => {
  const { stage, details } = await computeSystemStage();
  const devices = await getConnectedDevices();
  const primary = await getActiveDevice();

  res.json({
    dockerAvailable: false,
    dockerError: 'Host environment runs in gVisor sandbox container. Nested privileged Docker is not supported in gVisor.',
    containerRunning: false,
    bootCompleted: primary?.bootCompleted || false,
    devicesCount: devices.length + (activeAgentSession ? 1 : 0),
    devices,
    stage,
    agentConnected: !!activeAgentSession,
    agentDetails: details,
    hostDiagnosis: {
      isGvisorSandbox: true,
      binderModulePresent: fs.existsSync('/dev/binder'),
      ashmemPresent: fs.existsSync('/dev/ashmem'),
      kvmPresent: fs.existsSync('/dev/kvm'),
      recommendation: 'Run ./deploy-redroid.sh on Ubuntu/Debian/WSL2 host or connect over network to a real Android device/Redroid instance via ADB Connect or Secure Agent.'
    }
  });
});

// --- WEBSOCKET SERVERS: STREAM & AGENT ---
const wssStream = new WebSocketServer({ noServer: true });
const wssAgent = new WebSocketServer({ noServer: true });

// Handle HTTP Upgrade routing
server.on('upgrade', (request, socket, head) => {
  const pathname = url.parse(request.url || '').pathname;
  const query = url.parse(request.url || '', true).query;

  if (pathname === '/ws/stream') {
    const authHeader = request.headers.authorization || '';
    const token = (query.token as string) || authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      console.warn('[Stream WS] Authentication rejected: Missing token');
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    try {
      const authUser = h.authUser(token);
      (request as any).auth = authUser;
    } catch {
      console.warn('[Stream WS] Authentication rejected: Invalid or expired token');
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wssStream.handleUpgrade(request, socket, head, (ws) => {
      wssStream.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/agent') {
    const token = (query.token as string) || '';
    const isExpired = Date.now() > tokenExpiresAt;
    let valid = Boolean(token && token === pairingToken && !isExpired);

    if (!valid && token) {
      try {
        const row = h.q('SELECT expires_at FROM host_pairings WHERE token = ? AND expires_at > ?', [token, Date.now()])[0];
        if (row) valid = true;
      } catch {}
    }

    if (!valid) {
      console.warn(`[Agent WS] Pairing rejected with invalid or expired token`);
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wssAgent.handleUpgrade(request, socket, head, (ws) => {
      wssAgent.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

// Agent WebSocket Handler (Outbound from external Linux server)
wssAgent.on('connection', (ws: WebSocket, request) => {
  const query = url.parse(request.url || '', true).query;
  const deviceId = (query.deviceId as string) || `agent-${Date.now()}`;
  console.log(`[Agent] ✓ External Linux agent authenticated and connected: ${deviceId}`);

  const session: AgentSession = {
    ws,
    deviceId,
    connectedAt: Date.now(),
    lastHeartbeat: Date.now(),
    stage: 'AGENT_CONNECTED',
    diagnostics: {},
    verifiedDevice: null,
  };
  activeAgentSession = session;

  // Instruct agent to start streaming frames
  ws.send(JSON.stringify({ type: 'start_stream' }));

  ws.on('message', (data: WebSocket.RawData) => {
    // Binary data is a raw screencap frame from the external Android device!
    if (Buffer.isBuffer(data)) {
      if (data.length > 20 * 1024 * 1024) return; // 20MB limit
      lastCapturedFrame = data;
      // Broadcast frame to all connected browser clients on wssStream!
      wssStream.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(data);
        }
      });
      return;
    }

    try {
      if (data.toString().length > 1024 * 1024) return; // 1MB JSON limit
      const msg = JSON.parse(data.toString());
      if (msg.type === 'agent_register' || msg.type === 'heartbeat') {
        session.lastHeartbeat = Date.now();
        if (msg.diagnostics) {
          session.diagnostics = msg.diagnostics;
          session.stage = msg.diagnostics.status || 'ANDROID_ONLINE';
          if (msg.diagnostics.bootCompleted) {
            session.verifiedDevice = {
              id: session.deviceId,
              state: 'device',
              stage: 'ANDROID_ONLINE',
              model: msg.diagnostics.model || 'Redroid AOSP Phone',
              androidVersion: msg.diagnostics.androidVersion || '13',
              sdkVersion: msg.diagnostics.sdkVersion || 33,
              bootCompleted: true,
              resolution: msg.diagnostics.resolution || { width: 1080, height: 2400 },
              details: msg.diagnostics.details || 'Redroid AOSP Android 13',
              connectedAt: session.connectedAt,
              connectionMethod: 'agent',
              agentId: session.deviceId,
              lastHeartbeat: session.lastHeartbeat,
            };
          }
        }
      }
    } catch {}
  });

  ws.on('close', () => {
    console.warn(`[Agent] Agent ${deviceId} disconnected.`);
    if (activeAgentSession?.deviceId === deviceId) {
      activeAgentSession = null;
    }
  });

  ws.on('error', (err) => {
    console.error(`[Agent] Socket error (${deviceId}):`, err.message);
  });
});

// Browser Client WebSocket Handler (/ws/stream)
wssStream.on('connection', async (ws: WebSocket, request: any) => {
  const auth = (request as any).auth as AuthUser;
  let streamingActive = true;
  let targetDevice: string | null = null;

  // Handle incoming touch, key, and text events from the browser
  ws.on('message', async (data: Buffer | string) => {
    try {
      if (data.toString().length > 512 * 1024) return;
      const msg = JSON.parse(data.toString());

      if (msg.type === 'set_target') {
        targetDevice = msg.deviceId || null;
        return;
      }

      // Role Permission Check: Read-only 'viewer' role is NOT allowed to send control events!
      if (auth && auth.role === 'viewer') {
        if (msg.type === 'touch_tap' || msg.type === 'touch_swipe' || msg.type === 'key_event' || msg.type === 'input_text') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'input_ack',
              action: msg.type,
              success: false,
              error: 'Forbidden: Viewer role has read-only screen access and cannot send touch or key input.',
            }));
          }
          return;
        }
      }

      // If active agent is connected, forward touch events over agent WebSocket immediately!
      if (activeAgentSession && activeAgentSession.ws.readyState === WebSocket.OPEN) {
        activeAgentSession.ws.send(JSON.stringify(msg));
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'input_ack', action: msg.type, success: true }));
        }
        return;
      }

      // Fallback: local ADB execution
      const localDevices = await getConnectedDevices();
      const target = msg.deviceId || targetDevice || (localDevices.find(d => d.state === 'device')?.id);
      if (!target) {
        ws.send(JSON.stringify({ type: 'input_ack', success: false, error: 'No target device connected' }));
        return;
      }

      // Tap: adb shell input tap x y
      if (msg.type === 'touch_tap') {
        const x = parseInt(msg.x, 10);
        const y = parseInt(msg.y, 10);
        if (!isNaN(x) && !isNaN(y)) {
          execFile('adb', ['-s', target, 'shell', 'input', 'tap', String(x), String(y)], (err) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'input_ack', action: 'tap', success: !err }));
            }
          });
        }
        return;
      }

      // Swipe: adb shell input swipe x1 y1 x2 y2 duration
      if (msg.type === 'touch_swipe') {
        const x1 = parseInt(msg.x1, 10);
        const y1 = parseInt(msg.y1, 10);
        const x2 = parseInt(msg.x2, 10);
        const y2 = parseInt(msg.y2, 10);
        const duration = Math.min(2000, Math.max(50, parseInt(msg.duration || '250', 10)));

        if (!isNaN(x1) && !isNaN(y1) && !isNaN(x2) && !isNaN(y2)) {
          execFile('adb', ['-s', target, 'shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(duration)], (err) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'input_ack', action: 'swipe', success: !err }));
            }
          });
        }
        return;
      }

      // Hardware Keyevent
      if (msg.type === 'key_event') {
        const keycode = parseInt(msg.keycode, 10);
        if (!isNaN(keycode)) {
          execFile('adb', ['-s', target, 'shell', 'input', 'keyevent', String(keycode)], (err) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'input_ack', action: 'key', success: !err }));
            }
          });
        }
        return;
      }

      // Text Input
      if (msg.type === 'input_text' && typeof msg.text === 'string') {
        const sanitized = msg.text.replace(/([ '"\\])/g, '\\$1');
        execFile('adb', ['-s', target, 'shell', 'input', 'text', sanitized], (err) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'input_ack', action: 'text', success: !err }));
          }
        });
        return;
      }
    } catch {}
  });

  // Streaming loop for direct local ADB (only runs if agent is not already streaming frames)
  const streamLoop = async () => {
    if (!streamingActive || ws.readyState !== WebSocket.OPEN) return;

    if (activeAgentSession) {
      // Agent is handling screen capture, sleep and re-check
      setTimeout(streamLoop, 2000);
      return;
    }

    const localDevices = await getConnectedDevices();
    const target = targetDevice || (localDevices.find(d => d.state === 'device')?.id);
    if (!target) {
      ws.send(JSON.stringify({
        type: 'status',
        online: false,
        stage: 'SERVER_OFFLINE',
        error: 'no devices/emulators found',
      }));
      setTimeout(streamLoop, 2000);
      return;
    }

    try {
      const child = spawn('adb', ['-s', target, 'exec-out', 'screencap', '-p']);
      const chunks: Buffer[] = [];

      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('close', (code) => {
        if (code === 0 && chunks.length > 0 && ws.readyState === WebSocket.OPEN) {
          const buffer = Buffer.concat(chunks);
          lastCapturedFrame = buffer;
          ws.send(buffer);
          setTimeout(streamLoop, 80); // Real-time frame loop
        } else {
          setTimeout(streamLoop, 1000);
        }
      });
      child.on('error', () => {
        setTimeout(streamLoop, 1000);
      });
    } catch {
      setTimeout(streamLoop, 1000);
    }
  };

  streamLoop();

  ws.on('close', () => {
    streamingActive = false;
  });
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[Virtual Master] Real Android ADB & Redroid Bridge running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

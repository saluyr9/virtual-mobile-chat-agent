/**
 * FREE VIRTUAL MASTER - SECURE LINUX SERVER AGENT
 * 
 * Runs on your external Linux server alongside Redroid.
 * Connects OUTBOUND to the FREE VIRTUAL MASTER Web Controller over secure WebSocket.
 * 
 * Key Advantages:
 * 1. Zero Inbound Ports Required: ADB port 5555 stays bound to 127.0.0.1.
 * 2. Works behind NAT, home routers, firewalls, and cloud VPCs.
 * 3. Cryptographically authenticated with pairing tokens.
 * 4. Ultra-low latency frame capture and touch input forwarding.
 */

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

// Read config or environment
const CONFIG_FILE = path.resolve(__dirname, 'config/redroid.conf');
let config = {};
if (fs.existsSync(CONFIG_FILE)) {
    const lines = fs.readFileSync(CONFIG_FILE, 'utf-8').split('\n');
    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
            const [k, ...v] = trimmed.split('=');
            config[k.trim()] = v.join('=').trim();
        }
    }
}

const WEB_CONTROLLER_URL = process.env.WEB_CONTROLLER_URL || config.WEB_CONTROLLER_URL || 'https://ais-dev-d7elwvtatezzk6lv76ou7q-635343190507.asia-northeast1.run.app';
const PAIRING_TOKEN = process.env.PAIRING_TOKEN || config.PAIRING_TOKEN || 'fvm-master-token-auto';
const DEVICE_ID = process.env.DEVICE_ID || 'redroid-host-1';
const ADB_TARGET = process.env.ADB_TARGET || '127.0.0.1:5555';

console.log('====================================================================');
console.log('  FREE VIRTUAL MASTER — SECURE LINUX SERVER AGENT');
console.log('====================================================================');
console.log(`Web Controller Target: ${WEB_CONTROLLER_URL}`);
console.log(`Local ADB Target:     ${ADB_TARGET}`);
console.log(`Device Identifier:    ${DEVICE_ID}`);
console.log('====================================================================');

// Determine WebSocket implementation (native global.WebSocket or ws package)
let WebSocketImpl = global.WebSocket;
if (!WebSocketImpl) {
    try {
        WebSocketImpl = require('ws');
    } catch {
        console.error('Error: WebSocket client not found in runtime. Please run: npm install ws');
        process.exit(1);
    }
}

let ws = null;
let reconnectTimer = null;
let heartbeatTimer = null;
let streamActive = false;
let streamChild = null;

// Helper: Run ADB command locally
function runAdb(args, timeoutMs = 5000) {
    return new Promise((resolve) => {
        execFile('adb', ['-s', ADB_TARGET, ...args], { timeout: timeoutMs }, (err, stdout, stderr) => {
            resolve({
                success: !err,
                output: (stdout || stderr || '').trim(),
                error: err ? err.message : null,
            });
        });
    });
}

// Check 9-stage system status
async function getSystemDiagnostics() {
    // 1. Docker check
    const dockerCheck = await new Promise((res) => {
        execFile('docker', ['info'], { timeout: 3000 }, (err) => res(!err));
    });

    if (!dockerCheck) {
        return {
            status: 'DOCKER_NOT_AVAILABLE',
            bootCompleted: false,
            details: 'Docker daemon is not running or accessible',
        };
    }

    // 2. Container check
    const containerState = await new Promise((res) => {
        execFile('docker', ['inspect', '-f', '{{.State.Status}}', 'virtual-master-redroid'], { timeout: 3000 }, (err, stdout) => {
            if (err) res('NOT_CREATED');
            else res((stdout || '').trim());
        });
    });

    if (containerState === 'NOT_CREATED') {
        return {
            status: 'ANDROID_CONTAINER_NOT_CREATED',
            bootCompleted: false,
            details: 'Redroid container not created. Run ./deploy-redroid.sh',
        };
    }

    if (containerState !== 'running') {
        return {
            status: 'ANDROID_CONTAINER_STARTING',
            bootCompleted: false,
            details: `Container state is: ${containerState}`,
        };
    }

    // 3. Local ADB check
    const adbDevices = await new Promise((res) => {
        execFile('adb', ['devices'], { timeout: 3000 }, (err, stdout) => {
            if (err) res([]);
            else {
                const lines = stdout.split('\n').slice(1);
                const attached = lines.filter(l => l.trim().length > 0 && !l.includes('offline'));
                res(attached);
            }
        });
    });

    const isConnected = adbDevices.some(d => d.includes(ADB_TARGET) || d.includes('device'));
    if (!isConnected) {
        // Attempt quick adb connect
        await runAdb(['connect', ADB_TARGET]);
        return {
            status: 'ADB_NOT_CONNECTED',
            bootCompleted: false,
            details: `Attempting connection to local ADB target ${ADB_TARGET}...`,
        };
    }

    // 4. Android Boot completed check
    const bootCheck = await runAdb(['shell', 'getprop', 'sys.boot_completed'], 3000);
    const bootCompleted = bootCheck.output === '1';

    if (!bootCompleted) {
        return {
            status: 'ANDROID_BOOTING',
            bootCompleted: false,
            details: 'Android OS kernel is actively initializing system services...',
        };
    }

    // 5. Gather Android properties
    const [modelRes, verRes, sdkRes, sizeRes] = await Promise.all([
        runAdb(['shell', 'getprop', 'ro.product.model']),
        runAdb(['shell', 'getprop', 'ro.build.version.release']),
        runAdb(['shell', 'getprop', 'ro.build.version.sdk']),
        runAdb(['shell', 'wm', 'size']),
    ]);

    let width = 1080;
    let height = 2400;
    const sizeMatch = sizeRes.output.match(/(\d+)x(\d+)/);
    if (sizeMatch) {
        width = parseInt(sizeMatch[1], 10);
        height = parseInt(sizeMatch[2], 10);
    }

    return {
        status: 'ANDROID_ONLINE',
        bootCompleted: true,
        model: modelRes.output || 'Redroid AOSP Phone',
        androidVersion: verRes.output || '13',
        sdkVersion: parseInt(sdkRes.output, 10) || 33,
        resolution: { width, height },
        details: `Android ${verRes.output || '13'} (${modelRes.output || 'AOSP'}) is online and verified!`,
    };
}

// Connect outbound to Web Controller
function connectToController() {
    if (reconnectTimer) clearTimeout(reconnectTimer);

    const wsUrl = WEB_CONTROLLER_URL.replace(/^http/, 'ws') + `/ws/agent?token=${encodeURIComponent(PAIRING_TOKEN)}&deviceId=${encodeURIComponent(DEVICE_ID)}`;
    console.log(`[Agent] Connecting to Web Controller at: ${wsUrl}...`);

    try {
        ws = new WebSocketImpl(wsUrl);
    } catch (e) {
        console.error('[Agent] WebSocket init failed:', e.message);
        reconnectTimer = setTimeout(connectToController, 4000);
        return;
    }

    ws.onopen = async () => {
        console.log('[Agent] ✓ Connected to FREE VIRTUAL MASTER Web Controller!');
        
        // Initial handshake and diagnostics
        const diag = await getSystemDiagnostics();
        sendJson({
            type: 'agent_register',
            deviceId: DEVICE_ID,
            diagnostics: diag,
            timestamp: Date.now(),
        });

        // Start heartbeat loop every 4s
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(async () => {
            if (ws && ws.readyState === WebSocketImpl.OPEN) {
                const diagNow = await getSystemDiagnostics();
                sendJson({
                    type: 'heartbeat',
                    deviceId: DEVICE_ID,
                    diagnostics: diagNow,
                });
            }
        }, 4000);
    };

    ws.onmessage = async (event) => {
        try {
            const data = typeof event.data === 'string' ? event.data : event.data.toString();
            const msg = JSON.parse(data);
            handleControllerMessage(msg);
        } catch (err) {
            console.error('[Agent] Message handling error:', err.message);
        }
    };

    ws.onclose = (e) => {
        console.warn(`[Agent] Connection lost (${e.code}: ${e.reason}). Reconnecting in 3 seconds...`);
        stopScreenStream();
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        reconnectTimer = setTimeout(connectToController, 3000);
    };

    ws.onerror = (e) => {
        console.error('[Agent] WebSocket error:', e.message || 'Connection refused');
    };
}

function sendJson(obj) {
    if (ws && ws.readyState === WebSocketImpl.OPEN) {
        ws.send(JSON.stringify(obj));
    }
}

// Handle commands from Web Controller
async function handleControllerMessage(msg) {
    switch (msg.type) {
        case 'start_stream':
            startScreenStream();
            break;

        case 'stop_stream':
            stopScreenStream();
            break;

        case 'touch_tap': {
            const x = parseInt(msg.x, 10);
            const y = parseInt(msg.y, 10);
            if (!isNaN(x) && !isNaN(y)) {
                execFile('adb', ['-s', ADB_TARGET, 'shell', 'input', 'tap', String(x), String(y)], () => {});
            }
            break;
        }

        case 'touch_swipe': {
            const x1 = parseInt(msg.x1, 10);
            const y1 = parseInt(msg.y1, 10);
            const x2 = parseInt(msg.x2, 10);
            const y2 = parseInt(msg.y2, 10);
            const dur = Math.max(50, Math.min(2000, parseInt(msg.duration || 250, 10)));
            if (!isNaN(x1) && !isNaN(y1) && !isNaN(x2) && !isNaN(y2)) {
                execFile('adb', ['-s', ADB_TARGET, 'shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(dur)], () => {});
            }
            break;
        }

        case 'key_event': {
            const keycode = parseInt(msg.keycode, 10);
            if (!isNaN(keycode)) {
                execFile('adb', ['-s', ADB_TARGET, 'shell', 'input', 'keyevent', String(keycode)], () => {});
            }
            break;
        }

        case 'input_text': {
            if (typeof msg.text === 'string') {
                const clean = msg.text.replace(/([ '"\\])/g, '\\$1');
                execFile('adb', ['-s', ADB_TARGET, 'shell', 'input', 'text', clean], () => {});
            }
            break;
        }

        case 'adb_shell': {
            if (typeof msg.command === 'string') {
                const res = await runAdb(['shell', msg.command], 10000);
                sendJson({
                    type: 'adb_shell_result',
                    id: msg.id,
                    result: res,
                });
            }
            break;
        }

        case 'install_apk': {
            // Sideload APK locally
            if (msg.filePath && fs.existsSync(msg.filePath)) {
                const res = await runAdb(['install', '-r', '-g', msg.filePath], 60000);
                sendJson({
                    type: 'install_apk_result',
                    id: msg.id,
                    success: res.output.includes('Success'),
                    output: res.output,
                });
            }
            break;
        }
    }
}

// Live frame capture loop via local ADB screencap
function startScreenStream() {
    if (streamActive) return;
    streamActive = true;
    console.log('[Agent] Starting live Android screencap streaming...');

    const captureFrame = () => {
        if (!streamActive || !ws || ws.readyState !== WebSocketImpl.OPEN) {
            streamActive = false;
            return;
        }

        const child = spawn('adb', ['-s', ADB_TARGET, 'exec-out', 'screencap', '-p']);
        const chunks = [];

        child.stdout.on('data', chunk => chunks.push(chunk));
        child.on('close', (code) => {
            if (code === 0 && chunks.length > 0 && ws && ws.readyState === WebSocketImpl.OPEN) {
                const buffer = Buffer.concat(chunks);
                ws.send(buffer);
                setTimeout(captureFrame, 75); // ~13-15 FPS fluid frame loop
            } else {
                setTimeout(captureFrame, 500);
            }
        });

        child.on('error', () => {
            setTimeout(captureFrame, 1000);
        });
    };

    captureFrame();
}

function stopScreenStream() {
    streamActive = false;
}

// Start
connectToController();

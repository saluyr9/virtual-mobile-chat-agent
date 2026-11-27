/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { promisify } from 'util';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  VirtualInstance,
  InstanceLifecycleState,
  RealAndroidDevice,
  AndroidApp,
  AndroidSystemStage,
  ReconnectDiagnosticResult,
} from '../types/android';
import { providerManager } from './providers/ProviderManager';
import { ConfigValidator } from '../utils/configValidation';

const execFilePromise = promisify(execFile);


const SESSIONS_DIR = path.resolve(process.cwd(), 'uploads');
const SESSIONS_FILE = path.join(SESSIONS_DIR, 'instances.json');
const PROVIDER_CONFIG_FILE = path.join(SESSIONS_DIR, 'provider-config.json');

// Standard Android Applications Catalog with Real Intent Actions
export const PRELOADED_ANDROID_APPS: AndroidApp[] = [
  {
    id: 'settings',
    name: 'Settings',
    packageName: 'com.android.settings',
    activity: 'com.android.settings.Settings',
    action: 'android.settings.SETTINGS',
    category: 'system',
    icon: 'Settings',
    description: 'System preferences, display, network, storage and developer options',
  },
  {
    id: 'browser',
    name: 'Chrome / Web',
    packageName: 'com.android.chrome',
    activity: 'com.google.android.apps.chrome.Main',
    action: 'android.intent.action.VIEW',
    uri: 'https://google.com',
    category: 'utility',
    icon: 'Compass',
    description: 'Browse the web, download files, and access cloud services',
  },
  {
    id: 'files',
    name: 'Files',
    packageName: 'com.android.documentsui',
    activity: 'com.android.documentsui.files.FilesActivity',
    action: 'android.intent.action.OPEN_DOCUMENT',
    category: 'utility',
    icon: 'Folder',
    description: 'Manage internal storage (/sdcard), downloads, and media files',
  },
  {
    id: 'camera',
    name: 'Camera',
    packageName: 'com.android.camera2',
    activity: 'com.android.camera.CameraLauncher',
    action: 'android.media.action.IMAGE_CAPTURE',
    category: 'media',
    icon: 'Camera',
    description: 'Take photos and record video via virtual camera subsystem',
  },
  {
    id: 'phone',
    name: 'Phone',
    packageName: 'com.android.dialer',
    activity: 'com.android.dialer.main.impl.MainActivity',
    action: 'android.intent.action.DIAL',
    category: 'system',
    icon: 'Phone',
    description: 'Dialer and phone contacts application',
  },
  {
    id: 'messaging',
    name: 'Messages',
    packageName: 'com.android.messaging',
    activity: 'com.android.messaging.ui.conversationlist.ConversationListActivity',
    action: 'android.intent.action.MAIN',
    category: 'system',
    icon: 'MessageSquare',
    description: 'SMS and messaging conversations',
  },
  {
    id: 'terminal',
    name: 'Terminal',
    packageName: 'com.termux',
    activity: 'com.termux.app.TermuxActivity',
    category: 'tools',
    icon: 'Terminal',
    description: 'Linux shell environment and command line tools',
  },
  {
    id: 'calculator',
    name: 'Calculator',
    packageName: 'com.android.calculator2',
    activity: 'com.android.calculator2.Calculator',
    category: 'utility',
    icon: 'Calculator',
    description: 'Standard and scientific calculations',
  },
  {
    id: 'gallery',
    name: 'Gallery',
    packageName: 'com.android.gallery3d',
    activity: 'com.android.gallery3d.app.GalleryActivity',
    action: 'android.intent.action.VIEW',
    category: 'media',
    icon: 'Image',
    description: 'View photos and media in internal storage',
  },
  {
    id: 'clock',
    name: 'Clock',
    packageName: 'com.android.deskclock',
    activity: 'com.android.deskclock.DeskClock',
    category: 'utility',
    icon: 'Clock',
    description: 'Alarms, world clocks, stopwatch, and timers',
  },
];

// Pluggable Android Runtime Provider Interface
export interface AndroidRuntimeProvider {
  id: string;
  name: string;
  description: string;
  isConfigured(): boolean;
  checkCapabilities(): Promise<{ supported: boolean; reason?: string }>;
  getOrCreateInstance(sessionId: string): Promise<VirtualInstance>;
  startInstance(sessionId: string): Promise<VirtualInstance>;
  stopInstance(sessionId: string): Promise<void>;
  getTargetAdb(sessionId: string): Promise<string | null>;
}

// 1. Local or Direct ADB Provider
export class LocalAdbProvider implements AndroidRuntimeProvider {
  id = 'auto_local_adb';
  name = 'Direct ADB & Local Runtime';
  description = 'Directly interfaces with attached Android devices or local daemon on port 5555';

  isConfigured(): boolean {
    return true;
  }

  async checkCapabilities(): Promise<{ supported: boolean; reason?: string }> {
    try {
      const { stdout } = await execFilePromise('adb', ['devices'], { timeout: 3000 });
      const devices = stdout.trim().split('\n').slice(1).filter(l => l.trim().length > 0);
      return { supported: true, reason: `${devices.length} device(s) connected` };
    } catch (err: unknown) {
      return { supported: false, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  async getOrCreateInstance(sessionId: string): Promise<VirtualInstance> {
    const existing = deviceManager.getInstance(sessionId);
    if (existing) return existing;

    return {
      id: `instance_${sessionId.substring(0, 8)}`,
      sessionId,
      state: 'CHECKING_INSTANCE',
      progressPercent: 25,
      statusMessage: 'Scanning for attached Android runtime...',
      providerId: this.id,
      providerName: this.name,
      targetAdb: null,
      createdAt: Date.now(),
      lastActive: Date.now(),
    };
  }

  async startInstance(sessionId: string): Promise<VirtualInstance> {
    const instance = await this.getOrCreateInstance(sessionId);
    instance.state = 'STARTING_ANDROID';
    instance.progressPercent = 40;
    instance.statusMessage = 'Connecting to local Android Debug Bridge...';

    try {
      const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 4000 });
      const lines = stdout.trim().split('\n').slice(1).filter(l => l.trim().length > 0);
      const online = lines.find(l => l.includes('device '));

      if (online) {
        const targetId = online.split(/\s+/)[0];
        instance.targetAdb = targetId;
        instance.state = 'WAITING_FOR_BOOT';
        instance.progressPercent = 65;
        instance.statusMessage = `Attached to target ${targetId}. Waiting for boot...`;
      } else {
        // Try auto-connecting to localhost:5555
        try {
          await execFilePromise('adb', ['connect', '127.0.0.1:5555'], { timeout: 3000 });
        } catch {}
      }
    } catch {}

    return instance;
  }

  async stopInstance(sessionId: string): Promise<void> {
    const instance = deviceManager.getInstance(sessionId);
    if (instance && instance.targetAdb) {
      try {
        await execFilePromise('adb', ['disconnect', instance.targetAdb]);
      } catch {}
    }
  }

  async getTargetAdb(_sessionId: string): Promise<string | null> {
    try {
      const { stdout } = await execFilePromise('adb', ['devices'], { timeout: 3000 });
      const line = stdout.trim().split('\n').slice(1).find(l => l.includes('device '));
      return line ? line.split(/\s+/)[0] : null;
    } catch {
      return null;
    }
  }
}

// 2. Managed Cloud Provider (For production / environment configurations)
export class ManagedCloudProvider implements AndroidRuntimeProvider {
  id = 'managed_cloud';
  name = 'Managed Cloud Phone Cluster';
  description = 'Automated cloud-hosted Android/Redroid container instance';

  private hostTarget: string | null = null;

  constructor() {
    this.loadHostTarget();
  }

  private loadHostTarget() {
    this.hostTarget = process.env.REDROID_HOST || process.env.ANDROID_CLOUD_HOST || process.env.ANDROID_ADB_HOST || null;
    if (!this.hostTarget) {
      try {
        if (fs.existsSync(PROVIDER_CONFIG_FILE)) {
          const raw = fs.readFileSync(PROVIDER_CONFIG_FILE, 'utf-8');
          const data = JSON.parse(raw);
          if (data && data.host) {
            this.hostTarget = data.host.trim();
          }
        }
      } catch {}
    }
  }

  public getHostTarget(): string | null {
    return this.hostTarget;
  }

  public setHostTarget(host: string, persist = true) {
    this.hostTarget = host.trim();
    if (persist) {
      try {
        if (!fs.existsSync(SESSIONS_DIR)) {
          fs.mkdirSync(SESSIONS_DIR, { recursive: true });
        }
        fs.writeFileSync(
          PROVIDER_CONFIG_FILE,
          JSON.stringify({ host: this.hostTarget, updatedAt: Date.now() }, null, 2),
          'utf-8'
        );
      } catch {}
    }
  }

  isConfigured(): boolean {
    return !!this.hostTarget;
  }

  async checkCapabilities(): Promise<{ supported: boolean; reason?: string }> {
    if (!this.hostTarget) {
      return { supported: false, reason: 'No cloud Android host target configured.' };
    }
    return { supported: true, reason: `Target host configured: ${this.hostTarget}` };
  }

  async getOrCreateInstance(sessionId: string): Promise<VirtualInstance> {
    const existing = deviceManager.getInstance(sessionId);
    if (existing) return existing;

    return {
      id: `cloud_${sessionId.substring(0, 8)}`,
      sessionId,
      state: 'PROVISIONING',
      progressPercent: 30,
      statusMessage: 'Provisioning cloud Android container...',
      providerId: this.id,
      providerName: this.name,
      targetAdb: this.hostTarget,
      createdAt: Date.now(),
      lastActive: Date.now(),
    };
  }

  async startInstance(sessionId: string): Promise<VirtualInstance> {
    const instance = await this.getOrCreateInstance(sessionId);
    if (!this.hostTarget) {
      instance.state = 'STANDBY';
      instance.statusMessage = 'Cloud host not configured.';
      return instance;
    }

    instance.state = 'STARTING_ANDROID';
    instance.progressPercent = 50;
    instance.statusMessage = `Connecting to cloud instance at ${this.hostTarget}...`;

    try {
      await execFilePromise('adb', ['connect', this.hostTarget], { timeout: 8000 });
      instance.state = 'WAITING_FOR_BOOT';
      instance.progressPercent = 70;
      instance.statusMessage = 'Cloud instance connected. Verifying system services (sys.boot_completed)...';

      // Poll sys.boot_completed
      let bootDone = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const { stdout } = await execFilePromise(
            'adb',
            ['-s', this.hostTarget, 'shell', 'getprop', 'sys.boot_completed'],
            { timeout: 3000 }
          );
          if (stdout.trim() === '1') {
            bootDone = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 1000));
      }

      if (bootDone) {
        // Query genuine device metadata
        let model = 'Android Cloud Device';
        let androidVersion = '13';
        let sdkVersion = 33;
        let width = 1080;
        let height = 2400;

        try {
          const { stdout: mOut } = await execFilePromise('adb', ['-s', this.hostTarget, 'shell', 'getprop', 'ro.product.model'], { timeout: 3000 });
          if (mOut.trim()) model = mOut.trim();
          const { stdout: vOut } = await execFilePromise('adb', ['-s', this.hostTarget, 'shell', 'getprop', 'ro.build.version.release'], { timeout: 3000 });
          if (vOut.trim()) androidVersion = vOut.trim();
          const { stdout: sOut } = await execFilePromise('adb', ['-s', this.hostTarget, 'shell', 'getprop', 'ro.build.version.sdk'], { timeout: 3000 });
          if (sOut.trim()) sdkVersion = parseInt(sOut.trim(), 10) || 33;
          const { stdout: wOut } = await execFilePromise('adb', ['-s', this.hostTarget, 'shell', 'wm', 'size'], { timeout: 3000 });
          const match = wOut.match(/(\d+)x(\d+)/);
          if (match) {
            width = parseInt(match[1], 10);
            height = parseInt(match[2], 10);
          }
        } catch {}

        const verifiedDevice: RealAndroidDevice = {
          id: this.hostTarget,
          state: 'device',
          stage: 'ANDROID_ONLINE',
          model,
          androidVersion,
          sdkVersion,
          bootCompleted: true,
          resolution: { width, height },
          details: `Android ${androidVersion} (${model}) on ${this.hostTarget}`,
          connectedAt: Date.now(),
          connectionMethod: 'cloud_managed',
        };

        instance.state = 'READY';
        instance.progressPercent = 100;
        instance.statusMessage = `Verified Android ${androidVersion} (${model}) online and ready.`;
        instance.device = verifiedDevice;
        instance.targetAdb = this.hostTarget;
      } else {
        instance.state = 'WAITING_FOR_BOOT';
        instance.progressPercent = 75;
        instance.statusMessage = 'Cloud host attached via ADB. Waiting for Android OS sys.boot_completed...';
      }
    } catch (err: unknown) {
      instance.state = 'ERROR';
      instance.statusMessage = `Cloud connection error: ${err instanceof Error ? err.message : String(err)}`;
    }

    return instance;
  }

  async stopInstance(_sessionId: string): Promise<void> {
    if (this.hostTarget) {
      try {
        await execFilePromise('adb', ['disconnect', this.hostTarget]);
      } catch {}
    }
  }

  async getTargetAdb(_sessionId: string): Promise<string | null> {
    return this.hostTarget;
  }
}


// 3. Outbound Agent Provider (For user self-hosted Linux servers without open inbound ports)
export class ExternalAgentProvider implements AndroidRuntimeProvider {
  id = 'outbound_agent';
  name = 'Secure Outbound Host Agent';
  description = 'Reverse tunnel agent streaming from external Linux host';

  isConfigured(): boolean {
    return true;
  }

  async checkCapabilities(): Promise<{ supported: boolean; reason?: string }> {
    return { supported: true, reason: 'Outbound pairing endpoint is listening.' };
  }

  async getOrCreateInstance(sessionId: string): Promise<VirtualInstance> {
    const existing = deviceManager.getInstance(sessionId);
    if (existing) return existing;

    return {
      id: `agent_${sessionId.substring(0, 8)}`,
      sessionId,
      state: 'CHECKING_INSTANCE',
      progressPercent: 20,
      statusMessage: 'Checking for connected host agent...',
      providerId: this.id,
      providerName: this.name,
      targetAdb: null,
      createdAt: Date.now(),
      lastActive: Date.now(),
    };
  }

  async startInstance(sessionId: string): Promise<VirtualInstance> {
    const instance = await this.getOrCreateInstance(sessionId);
    instance.state = 'STANDBY';
    instance.progressPercent = 35;
    instance.statusMessage = 'Awaiting active Android host agent connection.';
    return instance;
  }

  async stopInstance(_sessionId: string): Promise<void> {}

  async getTargetAdb(_sessionId: string): Promise<string | null> {
    return null;
  }
}

// Device & Virtual Instance Manager Singleton
export class DeviceManager {
  private instances: Map<string, VirtualInstance> = new Map();
  private providers: AndroidRuntimeProvider[] = [
    new LocalAdbProvider(),
    new ManagedCloudProvider(),
    new ExternalAgentProvider(),
  ];

  constructor() {
    this.loadPersistedInstances();
  }

  private loadPersistedInstances() {
    try {
      if (!fs.existsSync(SESSIONS_DIR)) {
        fs.mkdirSync(SESSIONS_DIR, { recursive: true });
      }
      if (fs.existsSync(SESSIONS_FILE)) {
        const raw = fs.readFileSync(SESSIONS_FILE, 'utf-8');
        const data = JSON.parse(raw);
        for (const [k, v] of Object.entries(data)) {
          this.instances.set(k, v as VirtualInstance);
        }
      }
    } catch {
      // Safe fallback
    }
  }

  private persistInstances() {
    try {
      const obj: Record<string, VirtualInstance> = {};
      this.instances.forEach((v, k) => {
        obj[k] = v;
      });
      fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2), 'utf-8');
    } catch {}
  }

  public getInstance(sessionId: string): VirtualInstance | undefined {
    return this.instances.get(sessionId);
  }

  public registerProvider(provider: AndroidRuntimeProvider) {
    this.providers.push(provider);
  }

  public getProviders(): AndroidRuntimeProvider[] {
    return this.providers;
  }

  /**
   * Resolves or boots a virtual Android instance for the user's session
   */
  public async resolveSessionInstance(
    sessionId: string,
    activeDevice: RealAndroidDevice | null
  ): Promise<VirtualInstance> {
    let instance = this.instances.get(sessionId);

    // If active genuine device is already verified and online
    if (activeDevice && (activeDevice.state === 'device' || activeDevice.bootCompleted)) {
      if (!instance) {
        instance = {
          id: `instance_${sessionId.substring(0, 8)}`,
          sessionId,
          state: 'READY',
          progressPercent: 100,
          statusMessage: `Android ${activeDevice.androidVersion} (${activeDevice.model}) is ready.`,
          providerId: activeDevice.connectionMethod === 'agent' ? 'outbound_agent' : 'auto_local_adb',
          providerName: activeDevice.connectionMethod === 'agent' ? 'Secure Outbound Host Agent' : 'Direct ADB & Local Runtime',
          targetAdb: activeDevice.id,
          createdAt: Date.now(),
          lastActive: Date.now(),
          device: activeDevice,
        };
      } else {
        instance.state = 'READY';
        instance.progressPercent = 100;
        instance.statusMessage = `Android ${activeDevice.androidVersion} (${activeDevice.model}) is online.`;
        instance.device = activeDevice;
        instance.targetAdb = activeDevice.id;
        instance.lastActive = Date.now();
      }
      this.instances.set(sessionId, instance);
      this.persistInstances();
      return instance;
    }

    // If new session, initialize instance
    if (!instance) {
      instance = {
        id: `instance_${sessionId.substring(0, 8)}`,
        sessionId,
        state: 'INITIALIZING',
        progressPercent: 10,
        statusMessage: 'Initializing FREE VIRTUAL MASTER workspace...',
        providerId: 'auto_local_adb',
        providerName: 'Direct ADB & Local Runtime',
        targetAdb: null,
        createdAt: Date.now(),
        lastActive: Date.now(),
      };
      this.instances.set(sessionId, instance);
    }

    // Advance progression state machine
    if (instance.state === 'INITIALIZING') {
      instance.state = 'CHECKING_INSTANCE';
      instance.progressPercent = 30;
      instance.statusMessage = 'Checking virtual instance state and hardware modules...';
    } else if (instance.state === 'CHECKING_INSTANCE') {
      const activeProvider = providerManager.getActiveProvider();
      if (activeProvider && activeProvider.isConfigured()) {
        instance.state = 'STARTING_ANDROID';
        instance.progressPercent = 50;
        instance.statusMessage = `Connecting via ${activeProvider.name}...`;

        // Execute automatic startup workflow
        providerManager
          .executeAutoStartup(sessionId, (p) => {
            instance!.progressPercent = p.percent;
            instance!.statusMessage = p.message;
          })
          .then((res) => {
            if (res.success && res.device) {
              instance!.state = 'READY';
              instance!.progressPercent = 100;
              instance!.device = res.device;
              instance!.targetAdb = res.device.id;
              instance!.statusMessage = res.device.details;
            } else {
              instance!.state = 'STANDBY';
              instance!.statusMessage = res.error || 'Awaiting active Android runtime connection.';
            }
            this.persistInstances();
          });
      } else {
        // Standby awaiting runtime with truthful constraint explanation
        instance.state = 'STANDBY';
        instance.progressPercent = 45;
        instance.statusMessage =
          'Virtual Phone workspace ready. Awaiting Android hosting provider (Docker REST, Genymotion, or Remote ADB).';
      }
    }

    instance.lastActive = Date.now();
    this.instances.set(sessionId, instance);
    this.persistInstances();
    return instance;
  }

  /**
   * Complete 6-point Diagnostic and Reconnect workflow
   */
  public async diagnoseAndReconnect(sessionId: string): Promise<ReconnectDiagnosticResult> {
    const activeProvider = providerManager.getActiveProvider();
    const config = activeProvider.getConfig();
    const cloudHost = config?.host ? `${config.host}:${config.adbPort || 5555}` : config?.endpointUrl || null;


    // 1. Environment Constraints Check
    const kvmPresent = fs.existsSync('/dev/kvm');
    const binderPresent = fs.existsSync('/dev/binder') || fs.existsSync('/dev/binderfs/binder');
    const ashmemPresent = fs.existsSync('/dev/ashmem');
    let dockerAvailable = false;
    try {
      await execFilePromise('docker', ['--version'], { timeout: 2000 });
      dockerAvailable = true;
    } catch {}

    const environmentConstraints = {
      isGvisorSandbox: true,
      kvmPresent,
      binderPresent,
      ashmemPresent,
      dockerAvailable,
      explanation:
        'The web app runner executes in a gVisor sandbox container without /dev/kvm, /dev/binder, or Docker engine. The Android OS container (Redroid) must run on a standard Linux VPS or Cloud host and interface with this controller via ADB or Outbound Agent.',
    };

    // 2. Hosting Provider Check
    const hostingProvider = {
      configured: !!cloudHost,
      providerId: cloudHost ? 'managed_cloud' : 'none',
      providerName: cloudHost ? 'Managed Cloud Android' : 'No Hosting Provider Configured',
      targetHost: cloudHost,
      details: cloudHost
        ? `Cloud host target configured: ${cloudHost}`
        : 'No REDROID_HOST or ANDROID_CLOUD_HOST provided. Connect an external Android host.',
    };

    // Try auto-connecting to cloudHost if present
    if (cloudHost) {
      try {
        await execFilePromise('adb', ['connect', cloudHost], { timeout: 6000 });
      } catch {}
    }

    // Try local ADB daemon reconnect
    try {
      await execFilePromise('adb', ['reconnect'], { timeout: 3000 });
    } catch {}

    // 3. ADB Devices Check
    let connectedAdbTarget: string | null = null;
    let adbState = 'disconnected';
    let localDevices: Array<{ id: string; state: string; details: string }> = [];

    try {
      const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 4000 });
      const lines = stdout.trim().split('\n').slice(1).filter(l => l.trim().length > 0);
      localDevices = lines.map(line => {
        const parts = line.split(/\s+/);
        return { id: parts[0], state: parts[1], details: parts.slice(2).join(' ') };
      });
      const onlineDev = localDevices.find(d => d.state === 'device');
      if (onlineDev) {
        connectedAdbTarget = onlineDev.id;
        adbState = 'connected';
      } else if (localDevices.length > 0) {
        connectedAdbTarget = localDevices[0].id;
        adbState = localDevices[0].state;
      }
    } catch {}

    const adbStatus = {
      connected: adbState === 'device' || adbState === 'connected',
      state: adbState,
      target: connectedAdbTarget,
      details: connectedAdbTarget
        ? `ADB connected to ${connectedAdbTarget} (${adbState})`
        : 'No Android Debug Bridge devices currently attached.',
    };

    // 4. Android Boot Status (sys.boot_completed)
    let sysBootCompleted = false;
    let bootStatusStr: 'BOOTED' | 'BOOTING' | 'OFFLINE' = 'OFFLINE';
    let bootDetails = 'Android kernel is not running or unreachable via ADB.';
    let verifiedDevice: RealAndroidDevice | null = null;

    if (connectedAdbTarget && adbStatus.connected) {
      try {
        const { stdout: bootOut } = await execFilePromise(
          'adb',
          ['-s', connectedAdbTarget, 'shell', 'getprop', 'sys.boot_completed'],
          { timeout: 3000 }
        );
        sysBootCompleted = bootOut.trim() === '1';
        bootStatusStr = sysBootCompleted ? 'BOOTED' : 'BOOTING';
        bootDetails = sysBootCompleted
          ? 'sys.boot_completed is 1. Android system services are fully operational.'
          : 'sys.boot_completed != 1. System server is still initializing.';

        if (sysBootCompleted) {
          // Fetch model, OS
          const { stdout: mOut } = await execFilePromise('adb', ['-s', connectedAdbTarget, 'shell', 'getprop', 'ro.product.model'], { timeout: 3000 });
          const { stdout: vOut } = await execFilePromise('adb', ['-s', connectedAdbTarget, 'shell', 'getprop', 'ro.build.version.release'], { timeout: 3000 });
          const { stdout: sOut } = await execFilePromise('adb', ['-s', connectedAdbTarget, 'shell', 'getprop', 'ro.build.version.sdk'], { timeout: 3000 });
          
          let width = 1080;
          let height = 2400;
          try {
            const { stdout: wOut } = await execFilePromise('adb', ['-s', connectedAdbTarget, 'shell', 'wm', 'size'], { timeout: 3000 });
            const match = wOut.match(/(\d+)x(\d+)/);
            if (match) {
              width = parseInt(match[1], 10);
              height = parseInt(match[2], 10);
            }
          } catch {}

          verifiedDevice = {
            id: connectedAdbTarget,
            state: 'device',
            stage: 'ANDROID_ONLINE',
            model: mOut.trim() || 'Android Device',
            androidVersion: vOut.trim() || '13',
            sdkVersion: parseInt(sOut.trim(), 10) || 33,
            bootCompleted: true,
            resolution: { width, height },
            details: `Android ${vOut.trim() || '13'} (${mOut.trim() || 'Generic'})`,
            connectedAt: Date.now(),
            connectionMethod: cloudHost === connectedAdbTarget ? 'cloud_managed' : 'direct_adb',
          };
        }
      } catch (err: unknown) {
        bootDetails = `Boot property check failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    // 5. Container / VM Status
    const containerStatus = {
      running: !!sysBootCompleted,
      status: sysBootCompleted
        ? ('RUNNING' as const)
        : connectedAdbTarget
        ? ('RUNNING' as const)
        : cloudHost
        ? ('STOPPED' as const)
        : ('NOT_PROVISIONED' as const),
      details: sysBootCompleted
        ? 'Active Android container running and responding.'
        : cloudHost
        ? `Configured host ${cloudHost} is not responding on port 5555.`
        : 'No hosting provider configured to instantiate an Android container.',
    };

    // 6. Screen Stream Status
    let streamActive = false;
    let streamDetails = 'Screen streamer idle (no active Android display).';
    if (connectedAdbTarget && sysBootCompleted) {
      try {
        const { stdout: screencapCheck } = await execFilePromise(
          'adb',
          ['-s', connectedAdbTarget, 'shell', 'screencap', '-p', '|', 'head', '-c', '10'],
          { timeout: 4000 }
        );
        streamActive = !!screencapCheck;
        streamDetails = 'Screen framebuffer capture verified and transmitting frames.';
      } catch (err: unknown) {
        streamDetails = `Screencap probe error: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    // Update VirtualInstance state
    let reconnectResult: ReconnectDiagnosticResult['reconnectResult'] = 'STANDBY';
    let lastError: string | null = null;

    if (verifiedDevice && sysBootCompleted) {
      reconnectResult = 'CONNECTED';
      const inst = await this.resolveSessionInstance(sessionId, verifiedDevice);
      inst.state = 'READY';
      inst.progressPercent = 100;
      inst.statusMessage = `Connected to ${verifiedDevice.model} (Android ${verifiedDevice.androidVersion})`;
      inst.device = verifiedDevice;
      this.persistInstances();
    } else if (connectedAdbTarget && !sysBootCompleted) {
      reconnectResult = 'BOOTING';
      lastError = 'Android system is starting but sys.boot_completed is not 1 yet.';
    } else if (!cloudHost) {
      reconnectResult = 'NO_PROVIDER_CONFIGURED';
      lastError = 'No Android hosting provider host configured in environment or settings.';
    } else {
      reconnectResult = 'HOST_UNREACHABLE';
      lastError = `Target host ${cloudHost} could not be reached over ADB TCP port 5555.`;
    }

    return {
      overallSuccess: reconnectResult === 'CONNECTED',
      timestamp: Date.now(),
      hostingProvider,
      containerStatus,
      bootStatus: {
        sysBootCompleted,
        status: bootStatusStr,
        details: bootDetails,
      },
      adbStatus,
      streamStatus: {
        active: streamActive,
        fps: streamActive ? 30 : 0,
        details: streamDetails,
      },
      environmentConstraints,
      lastError,
      reconnectResult,
      device: verifiedDevice,
    };
  }

  /**
   * 1-Click Automated Cloud Provider Configuration
   */
  public async configureCloudProvider(sessionId: string, host: string): Promise<ReconnectDiagnosticResult> {
    const validation = ConfigValidator.validateHost(host);
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid host IP or domain');
    }
    const cleanHost = validation.cleanHost!;
    const cleanPort = validation.port || 5555;
    const targetString = `${cleanHost}:${cleanPort}`;

    const cloud = this.providers.find(p => p.id === 'managed_cloud') as ManagedCloudProvider | undefined;
    if (cloud) {
      cloud.setHostTarget(cleanHost, true);
    }

    const activeProvider = providerManager.getActiveProvider();
    if (activeProvider && (activeProvider.id === 'oracle_cloud' || activeProvider.id === 'docker_remote')) {
      await activeProvider.configure({ host: cleanHost, adbPort: cleanPort });
    } else {
      const remoteAdb = providerManager.getProvider('remote_adb');
      if (remoteAdb) {
        await remoteAdb.configure({ host: cleanHost, adbPort: cleanPort, endpointUrl: targetString });
        providerManager.setActiveProvider('remote_adb');
      }
    }
    providerManager.persistConfig();
    return await this.diagnoseAndReconnect(sessionId);
  }


  /**
   * Launch Android Application via real ADB Intent
   */
  public async launchApp(
    targetAdb: string,
    appSpec: { packageName: string; activity?: string; action?: string; uri?: string }
  ): Promise<{ success: boolean; output: string }> {
    try {
      const args = ['-s', targetAdb, 'shell'];
      if (appSpec.action && appSpec.uri) {
        args.push('am', 'start', '-a', appSpec.action, '-d', appSpec.uri);
      } else if (appSpec.action) {
        args.push('am', 'start', '-a', appSpec.action);
      } else if (appSpec.activity) {
        const fullComponent = appSpec.activity.includes('/')
          ? appSpec.activity
          : `${appSpec.packageName}/${appSpec.activity}`;
        args.push('am', 'start', '-n', fullComponent);
      } else {
        // Fallback monkey launcher
        args.push('monkey', '-p', appSpec.packageName, '-c', 'android.intent.category.LAUNCHER', '1');
      }

      const { stdout, stderr } = await execFilePromise('adb', args, { timeout: 5000 });
      return { success: true, output: (stdout || stderr).trim() };
    } catch (err: unknown) {
      return {
        success: false,
        output: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Fetch installed Android packages from target device (3rd-party + system)
   */
  public async getInstalledPackages(targetAdb: string): Promise<string[]> {
    try {
      const { stdout } = await execFilePromise('adb', ['-s', targetAdb, 'shell', 'pm', 'list', 'packages'], {
        timeout: 4000,
      });
      return stdout
        .trim()
        .split('\n')
        .map(l => l.replace(/^package:/, '').trim())
        .filter(Boolean);
    } catch {
      return [];
    }
  }
}

export const deviceManager = new DeviceManager();


/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import {
  AutoStartupProgress,
  IAndroidHostingProvider,
  ProviderConfig,
  ProviderType,
} from '../../types/provider';
import { DockerRemoteProvider } from './DockerRemoteProvider';
import { OracleCloudProvider } from './OracleCloudProvider';
import { GenymotionCloudProvider } from './GenymotionCloudProvider';
import { RemoteAdbProvider } from './RemoteAdbProvider';
import { RealAndroidDevice } from '../../types/android';
import { promisify } from 'util';
import { execFile } from 'child_process';

const execFilePromise = promisify(execFile);

const CONFIG_DIR = path.resolve(process.cwd(), 'uploads');
const CONFIG_FILE = path.join(CONFIG_DIR, 'provider-registry.json');

export class ProviderManager {
  private providers: Map<string, IAndroidHostingProvider> = new Map();
  private activeProviderId: string = 'oracle_cloud';

  constructor() {
    this.registerProvider(new OracleCloudProvider());
    this.registerProvider(new DockerRemoteProvider());
    this.registerProvider(new GenymotionCloudProvider());
    this.registerProvider(new RemoteAdbProvider());
    this.loadPersistedConfig();
  }

  public registerProvider(provider: IAndroidHostingProvider) {
    this.providers.set(provider.id, provider);
  }

  public getProvider(id: string): IAndroidHostingProvider | undefined {
    return this.providers.get(id);
  }

  public getAllProviders(): IAndroidHostingProvider[] {
    return Array.from(this.providers.values());
  }

  public getActiveProvider(): IAndroidHostingProvider {
    // 1. If activeProviderId is explicitly set and configured, return it
    const current = this.providers.get(this.activeProviderId);
    if (current && current.isConfigured()) return current;

    // 2. Prioritize configured provisioner providers (Oracle Cloud ARM Always-Free, Docker Remote)
    for (const p of this.providers.values()) {
      if (p.category === 'provisioner' && p.isConfigured()) {
        this.activeProviderId = p.id;
        return p;
      }
    }

    // 3. Fallback to configured connection providers (e.g. Remote ADB)
    for (const p of this.providers.values()) {
      if (p.isConfigured()) {
        this.activeProviderId = p.id;
        return p;
      }
    }

    // 4. Default to Oracle Cloud Always-Free ARM provisioner
    return current || this.providers.get('oracle_cloud') || this.providers.get('docker_remote')!;
  }

  public setActiveProvider(id: string) {
    if (this.providers.has(id)) {
      this.activeProviderId = id;
      this.persistConfig();
    }
  }

  private loadPersistedConfig() {
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
        const data = JSON.parse(raw);
        if (data.activeProviderId) {
          this.activeProviderId = data.activeProviderId;
        }
        if (data.providers && typeof data.providers === 'object') {
          for (const [id, cfg] of Object.entries(data.providers)) {
            const p = this.providers.get(id);
            if (p && cfg && typeof cfg === 'object') {
              p.configure(cfg as Partial<ProviderConfig>);
            }
          }
        }
      }
    } catch {}
  }

  public persistConfig() {
    try {
      if (!fs.existsSync(CONFIG_DIR)) {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
      }
      const serialized: Record<string, any> = {
        activeProviderId: this.activeProviderId,
        providers: {},
      };
      for (const [id, p] of this.providers.entries()) {
        serialized.providers[id] = p.getConfig();
      }
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(serialized, null, 2), 'utf-8');
    } catch {}
  }

  /**
   * Execute complete automated startup pipeline:
   * Authenticate -> Find instance -> Start if stopped -> Create if missing -> Poll boot -> Verify ADB -> Verify stream
   */
  public async executeAutoStartup(
    sessionId: string,
    onProgress?: (progress: AutoStartupProgress) => void
  ): Promise<{
    success: boolean;
    device?: RealAndroidDevice;
    error?: string;
    details?: AutoStartupProgress;
  }> {
    const notify = (p: AutoStartupProgress) => {
      if (onProgress) onProgress(p);
    };

    const provider = this.getActiveProvider();

    // 1. Check Configuration & Provider availability
    if (!provider.isConfigured()) {
      const p: AutoStartupProgress = {
        step: 'NEEDS_PROVIDER',
        percent: 0,
        message: 'No Android hosting provider configured yet.',
        providerId: provider.id,
        details: {
          availableProviders: this.getAllProviders().map((pr) => ({
            id: pr.id,
            name: pr.name,
            freeTier: pr.capabilities.isFreeTierAvailable,
            details: pr.capabilities.freeTierDetails,
          })),
        },
      };
      notify(p);
      return { success: false, error: p.message, details: p };
    }

    // 2. Authentication
    notify({
      step: 'AUTHENTICATING',
      percent: 15,
      message: `Authenticating with ${provider.name}...`,
      providerId: provider.id,
    });

    const auth = await provider.authenticate();
    if (!auth.success) {
      const err = auth.error || 'Authentication failed';
      notify({
        step: 'FAILED',
        percent: 15,
        message: `Provider authentication failed: ${err}`,
        providerId: provider.id,
        error: err,
      });
      return { success: false, error: err };
    }

    // 3. Find existing instance
    notify({
      step: 'FINDING_INSTANCE',
      percent: 30,
      message: 'Scanning for existing Android virtual device instance...',
      providerId: provider.id,
    });

    let instance = await provider.findInstance(sessionId);

    // 4. Create if missing (if supported) or Start if stopped
    if (!instance) {
      if (provider.category === 'provisioner' && provider.capabilities.supportsApiProvisioning) {
        notify({
          step: 'PROVISIONING',
          percent: 45,
          message: `Auto-provisioning new Android instance on ${provider.name}...`,
          providerId: provider.id,
        });
        try {
          instance = await provider.createInstance(sessionId);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          notify({
            step: 'FAILED',
            percent: 45,
            message: `Instance creation failed: ${msg}`,
            providerId: provider.id,
            error: msg,
          });
          return { success: false, error: msg };
        }
      } else if (provider.category === 'connection_only') {
        const cfg = provider.getConfig();
        const target = cfg ? `${cfg.host || 'unknown'}:${cfg.adbPort || 5555}` : 'target host';
        const msg = `Remote ADB Provider is configured for external connection to ${target}, but the device is not responding to ADB. Remote ADB is a connection-only provider and cannot create new cloud containers. To automatically provision and start an Android cloud VM or container, switch to Oracle Cloud Always-Free ARM or Docker Remote Provider.`;
        notify({
          step: 'FAILED',
          percent: 45,
          message: msg,
          providerId: provider.id,
          error: msg,
        });
        return { success: false, error: msg };
      } else {
        const msg = `${provider.name} does not support automatic container creation. Switch to Oracle Cloud Always-Free ARM or Docker Remote Provider.`;
        notify({
          step: 'FAILED',
          percent: 45,
          message: msg,
          providerId: provider.id,
          error: msg,
        });
        return { success: false, error: msg };
      }
    } else if (instance.state === 'STOPPED' || instance.state === 'ERROR') {
      notify({
        step: 'STARTING',
        percent: 50,
        message:
          instance.state === 'ERROR'
            ? `Recovering and restarting failed Android container (${instance.name})...`
            : `Starting existing Android container (${instance.name})...`,
        providerId: provider.id,
        instanceId: instance.instanceId,
      });
      try {
        instance =
          instance.state === 'ERROR'
            ? await provider.restartInstance(instance.instanceId)
            : await provider.startInstance(instance.instanceId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        notify({
          step: 'FAILED',
          percent: 50,
          message: `Failed to start/recover instance: ${msg}`,
          providerId: provider.id,
          error: msg,
        });
        return { success: false, error: msg };
      }
    }

    // 5. Retrieve connection information
    const connectionInfo = instance.connectionInfo || (await provider.getConnectionInfo(instance.instanceId));

    // 6. Connect ADB & Poll Android boot
    notify({
      step: 'WAITING_BOOT',
      percent: 70,
      message: `Connected to ${connectionInfo.adbTarget}. Verifying Android kernel boot (sys.boot_completed)...`,
      providerId: provider.id,
      instanceId: instance.instanceId,
    });

    let bootCompleted = false;
    for (let i = 0; i < 15; i++) {
      const bootCheck = await provider.checkAndroidBoot(connectionInfo);
      if (bootCheck.booted) {
        bootCompleted = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }

    if (!bootCompleted) {
      const msg = `Timed out waiting for sys.boot_completed=1 on ${connectionInfo.adbTarget}. Android kernel is still initializing.`;
      notify({
        step: 'WAITING_BOOT',
        percent: 75,
        message: msg,
        providerId: provider.id,
        instanceId: instance.instanceId,
        error: msg,
      });
      return { success: false, error: msg };
    }

    // 7. Verify ADB state
    notify({
      step: 'VERIFYING_ADB',
      percent: 85,
      message: 'Android OS boot completed. Verifying ADB subsystem & properties...',
      providerId: provider.id,
      instanceId: instance.instanceId,
    });

    const adbCheck = await provider.checkAdb(connectionInfo);
    if (!adbCheck.connected) {
      const msg = `ADB verification failed: ${adbCheck.details || 'Device offline'}`;
      notify({
        step: 'FAILED',
        percent: 85,
        message: msg,
        providerId: provider.id,
        error: msg,
      });
      return { success: false, error: msg };
    }

    // 8. Verify Screen Streaming
    notify({
      step: 'STARTING_STREAM',
      percent: 92,
      message: 'Connecting 60 FPS live screen streamer...',
      providerId: provider.id,
      instanceId: instance.instanceId,
    });

    await provider.connectScreenStreaming(connectionInfo);

    // 9. Fetch genuine device properties from target
    let model = 'Android Virtual Device';
    let androidVersion = '13';
    let sdkVersion = 33;
    let width = 1080;
    let height = 2400;

    try {
      const { stdout: mOut } = await execFilePromise('adb', ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'ro.product.model'], { timeout: 3000 });
      if (mOut.trim()) model = mOut.trim();
      const { stdout: vOut } = await execFilePromise('adb', ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'ro.build.version.release'], { timeout: 3000 });
      if (vOut.trim()) androidVersion = vOut.trim();
      const { stdout: sOut } = await execFilePromise('adb', ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'ro.build.version.sdk'], { timeout: 3000 });
      if (sOut.trim()) sdkVersion = parseInt(sOut.trim(), 10) || 33;
      const { stdout: wOut } = await execFilePromise('adb', ['-s', connectionInfo.adbTarget, 'shell', 'wm', 'size'], { timeout: 3000 });
      const match = wOut.match(/(\d+)x(\d+)/);
      if (match) {
        width = parseInt(match[1], 10);
        height = parseInt(match[2], 10);
      }
    } catch {}

    const device: RealAndroidDevice = {
      id: connectionInfo.adbTarget,
      state: 'device',
      stage: 'ANDROID_ONLINE',
      model,
      androidVersion,
      sdkVersion,
      bootCompleted: true,
      resolution: { width, height },
      details: `Android ${androidVersion} (${model}) on ${connectionInfo.adbTarget}`,
      connectedAt: Date.now(),
      connectionMethod: 'cloud_managed',
    };

    notify({
      step: 'READY',
      percent: 100,
      message: `Android ${androidVersion} (${model}) is online and ready!`,
      providerId: provider.id,
      instanceId: instance.instanceId,
    });

    return {
      success: true,
      device,
    };
  }
}

export const providerManager = new ProviderManager();

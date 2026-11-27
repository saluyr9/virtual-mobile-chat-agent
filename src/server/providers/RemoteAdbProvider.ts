/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { promisify } from 'util';
import { execFile } from 'child_process';
import {
  IAndroidHostingProvider,
  ProviderCapabilities,
  ProviderCategory,
  ProviderConfig,
  ProviderConnectionInfo,
  ProviderInstanceStatus,
  ProviderType,
} from '../../types/provider';
import { ConfigValidator } from '../../utils/configValidation';

const execFilePromise = promisify(execFile);

/**
 * RemoteAdbProvider
 * Interfaces directly with external Android runtime instances reachable over ADB TCP (e.g. Redroid on VPS, Cuttlefish, or Android Cloud).
 * Strictly a connection provider (category: 'connection_only') — does NOT manage container creation.
 */
export class RemoteAdbProvider implements IAndroidHostingProvider {
  public id = 'remote_adb';
  public name = 'Remote ADB Cloud Host';
  public category: ProviderCategory = 'connection_only';
  public providerType: ProviderType = 'remote_adb';
  public description =
    'Connects to a running Redroid, Cuttlefish, or remote Android device over ADB TCP (default port 5555). Instant zero-overhead connection without container orchestration.';

  public capabilities: ProviderCapabilities = {
    category: 'connection_only',
    supportsContainerExecution: false,
    supportsApiProvisioning: false,
    supportsLifecycleControl: true, // via adb reboot/reconnect
    supportsScreenStreaming: true,
    supportsPersistentStorage: true,
    isFreeTierAvailable: true,
    freeTierDetails:
      'Compatible with any free Linux host (Oracle Cloud Always Free ARM, homelab PC) running Redroid with port 5555 exposed.',
    requiredKernelFeatures: ['Remote Android OS with adbd listening on TCP'],
  };

  private config: ProviderConfig | null = null;

  constructor(initialConfig?: ProviderConfig) {
    if (initialConfig) {
      this.config = initialConfig;
    } else {
      const target = process.env.REDROID_HOST || process.env.ANDROID_CLOUD_HOST || process.env.ANDROID_ADB_HOST || null;
      if (target) {
        const parts = target.split(':');
        const validation = ConfigValidator.validateHost(parts[0]);
        if (validation.valid && validation.cleanHost) {
          this.config = {
            providerType: 'remote_adb',
            host: validation.cleanHost,
            adbPort: parts[1] ? parseInt(parts[1], 10) : 5555,
            endpointUrl: target,
          };
        }
      }
    }
  }

  public isConfigured(): boolean {
    return !!(this.config && this.config.host);
  }

  public getConfig(): ProviderConfig | null {
    return this.config;
  }

  public async configure(config: Partial<ProviderConfig> = {}): Promise<void> {
    const c = config || {};
    let rawHost = c.host || (c.endpointUrl ? c.endpointUrl.split(':')[0] : this.config?.host || '');
    if (rawHost) {
      const validation = ConfigValidator.validateHost(rawHost);
      if (!validation.valid) {
        throw new Error(`Invalid host: ${validation.error}`);
      }
      rawHost = validation.cleanHost || rawHost;
    }

    const adbPort = c.adbPort || (c.endpointUrl && c.endpointUrl.includes(':') ? parseInt(c.endpointUrl.split(':')[1], 10) : this.config?.adbPort || 5555);

    this.config = {
      providerType: 'remote_adb',
      host: rawHost,
      adbPort,
      endpointUrl: rawHost ? `${rawHost}:${adbPort}` : '',
      updatedAt: Date.now(),
    };
  }

  public async checkAvailability(): Promise<{ available: boolean; error?: string; latencyMs?: number }> {
    if (!this.isConfigured()) {
      return { available: false, error: 'Remote ADB host is not configured.' };
    }
    const target = `${this.config!.host}:${this.config!.adbPort}`;
    const start = Date.now();
    try {
      await execFilePromise('adb', ['connect', target], { timeout: 6000 });
      const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 3000 });
      const isOnline = stdout.includes(target) && stdout.includes('device');
      return {
        available: isOnline,
        latencyMs: Date.now() - start,
        error: isOnline ? undefined : `Target ${target} is reachable but not in 'device' state.`,
      };
    } catch (err: unknown) {
      return {
        available: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async authenticate(): Promise<{ success: boolean; user?: string; error?: string }> {
    return { success: true, user: 'adb-client' };
  }

  public async findInstance(_sessionId: string): Promise<ProviderInstanceStatus | null> {
    if (!this.isConfigured()) return null;
    const target = `${this.config!.host}:${this.config!.adbPort}`;

    try {
      await execFilePromise('adb', ['connect', target], { timeout: 4000 });
      const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 3000 });
      const line = stdout.split('\n').slice(1).find((l) => l.includes(target));

      if (!line) return null;

      const isRunning = line.includes('device');
      return {
        instanceId: target,
        name: `Android-${this.config!.host}`,
        state: isRunning ? 'RUNNING' : 'STOPPED',
        rawStatus: line.trim(),
        details: line.trim(),
        connectionInfo: {
          host: this.config!.host!,
          adbPort: this.config!.adbPort!,
          adbTarget: target,
        },
      };
    } catch {
      return null;
    }
  }

  public async createInstance(sessionId: string): Promise<ProviderInstanceStatus> {
    const existing = await this.findInstance(sessionId);
    if (existing) return existing;
    throw new Error('Remote ADB Provider connects to pre-deployed Android instances; automatic container creation requires Docker Remote Provider.');
  }

  public async startInstance(_instanceId: string): Promise<ProviderInstanceStatus> {
    if (!this.isConfigured()) throw new Error('Host not configured');
    const target = `${this.config!.host}:${this.config!.adbPort}`;
    await execFilePromise('adb', ['connect', target], { timeout: 5000 });
    return {
      instanceId: target,
      name: `Android-${this.config!.host}`,
      state: 'RUNNING',
      connectionInfo: {
        host: this.config!.host!,
        adbPort: this.config!.adbPort!,
        adbTarget: target,
      },
    };
  }

  public async stopInstance(_instanceId: string): Promise<void> {
    if (this.isConfigured()) {
      const target = `${this.config!.host}:${this.config!.adbPort}`;
      try {
        await execFilePromise('adb', ['disconnect', target], { timeout: 3000 });
      } catch {}
    }
  }

  public async restartInstance(instanceId: string): Promise<ProviderInstanceStatus> {
    if (!this.isConfigured()) throw new Error('Host not configured');
    const target = `${this.config!.host}:${this.config!.adbPort}`;
    try {
      await execFilePromise('adb', ['-s', target, 'reboot'], { timeout: 5000 });
    } catch {}
    return await this.startInstance(instanceId);
  }

  public async deleteInstance(_instanceId: string): Promise<void> {
    await this.stopInstance(_instanceId);
  }

  public async getInstanceStatus(instanceId: string): Promise<ProviderInstanceStatus> {
    const found = await this.findInstance('current');
    if (!found) {
      return {
        instanceId,
        name: `Android-${this.config?.host || 'unknown'}`,
        state: 'NOT_FOUND',
        details: 'Device unreachable via ADB.',
      };
    }
    return found;
  }

  public async getConnectionInfo(_instanceId: string): Promise<ProviderConnectionInfo> {
    if (!this.isConfigured()) throw new Error('Host not configured');
    return {
      host: this.config!.host!,
      adbPort: this.config!.adbPort!,
      adbTarget: `${this.config!.host}:${this.config!.adbPort}`,
    };
  }

  public async checkAndroidBoot(connectionInfo: ProviderConnectionInfo): Promise<{
    booted: boolean;
    sysBootCompleted: string;
    details?: string;
  }> {
    try {
      await execFilePromise('adb', ['connect', connectionInfo.adbTarget], { timeout: 4000 });
      const { stdout } = await execFilePromise(
        'adb',
        ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'sys.boot_completed'],
        { timeout: 3000 }
      );
      const val = stdout.trim();
      return {
        booted: val === '1',
        sysBootCompleted: val || '0',
        details: val === '1' ? 'Android kernel boot completed' : 'Booting...',
      };
    } catch (err: unknown) {
      return {
        booted: false,
        sysBootCompleted: '0',
        details: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async checkAdb(connectionInfo: ProviderConnectionInfo): Promise<{
    connected: boolean;
    deviceState: string;
    details?: string;
  }> {
    try {
      await execFilePromise('adb', ['connect', connectionInfo.adbTarget], { timeout: 4000 });
      const { stdout } = await execFilePromise('adb', ['devices', '-l'], { timeout: 3000 });
      const line = stdout.split('\n').slice(1).find((l) => l.includes(connectionInfo.adbTarget));
      const ok = !!(line && line.includes('device'));
      return {
        connected: ok,
        deviceState: ok ? 'device' : 'disconnected',
        details: line ? line.trim() : 'Device not found in adb devices list',
      };
    } catch (err: unknown) {
      return {
        connected: false,
        deviceState: 'error',
        details: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async connectScreenStreaming(connectionInfo: ProviderConnectionInfo): Promise<{
    streamReady: boolean;
    fps?: number;
    details?: string;
  }> {
    try {
      const { stdout } = await execFilePromise(
        'adb',
        ['-s', connectionInfo.adbTarget, 'shell', 'screencap', '-p', '|', 'head', '-c', '10'],
        { timeout: 4000 }
      );
      const ok = !!stdout && stdout.length > 0;
      return {
        streamReady: ok,
        fps: ok ? 30 : 0,
        details: ok ? 'Framebuffer stream active' : 'No stream bytes received',
      };
    } catch (err: unknown) {
      return {
        streamReady: false,
        fps: 0,
        details: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

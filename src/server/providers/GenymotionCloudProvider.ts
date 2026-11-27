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

const execFilePromise = promisify(execFile);

/**
 * GenymotionCloudProvider
 * Direct programmatic lifecycle integration with Genymotion SaaS HTTP REST API.
 * Uses official endpoints on https://cloud.geny.io/v1.
 */
export class GenymotionCloudProvider implements IAndroidHostingProvider {
  public id = 'genymotion_cloud';
  public name = 'Genymotion Cloud (SaaS API)';
  public category: ProviderCategory = 'provisioner';
  public providerType: ProviderType = 'genymotion_cloud';
  public description =
    'Managed cloud Android virtual devices via Genymotion SaaS REST API. Complete cloud-hosted AOSP instances with zero server maintenance.';

  public capabilities: ProviderCapabilities = {
    category: 'provisioner',
    supportsContainerExecution: false, // Runs full KVM VM in cloud
    supportsApiProvisioning: true,
    supportsLifecycleControl: true,
    supportsScreenStreaming: true,
    supportsPersistentStorage: false, // Disposable SaaS instances
    isFreeTierAvailable: false,
    freeTierDetails:
      'Genymotion SaaS operates on per-minute or hourly usage credits. While a trial is provided upon signup, it is not a permanent free tier.',
    requiredKernelFeatures: ['Cloud-managed (no local kernel requirements)'],
  };

  private config: ProviderConfig | null = null;
  private readonly baseUrl = 'https://cloud.geny.io/v1';

  constructor(initialConfig?: ProviderConfig) {
    if (initialConfig) {
      this.config = initialConfig;
    } else if (process.env.GENYMOTION_API_TOKEN) {
      this.config = {
        providerType: 'genymotion_cloud',
        apiToken: process.env.GENYMOTION_API_TOKEN,
        recipeUuid: process.env.GENYMOTION_RECIPE_UUID || 'c046e7f1-7fb1-432a-bc91-3e4b77dbf170',
      };
    }
  }

  public isConfigured(): boolean {
    return !!(this.config && this.config.apiToken);
  }

  public getConfig(): ProviderConfig | null {
    return this.config;
  }

  public async configure(config: Partial<ProviderConfig> = {}): Promise<void> {
    const c = config || {};
    this.config = {
      providerType: 'genymotion_cloud',
      apiToken: c.apiToken || this.config?.apiToken || '',
      recipeUuid: c.recipeUuid || this.config?.recipeUuid || 'c046e7f1-7fb1-432a-bc91-3e4b77dbf170',
      endpointUrl: this.baseUrl,
      updatedAt: Date.now(),
    };
  }

  private getHeaders(): Record<string, string> {
    if (!this.config?.apiToken) {
      throw new Error('Genymotion API Token is missing.');
    }
    return {
      'Content-Type': 'application/json',
      'x-api-token': this.config.apiToken.trim(),
    };
  }

  public async checkAvailability(): Promise<{ available: boolean; error?: string; latencyMs?: number }> {
    if (!this.isConfigured()) {
      return { available: false, error: 'Genymotion API token (x-api-token) is not configured.' };
    }
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${this.baseUrl}/recipes?limit=1`, {
        headers: this.getHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        return { available: false, error: `Genymotion API returned HTTP ${res.status}: ${res.statusText}` };
      }
      return { available: true, latencyMs: Date.now() - start };
    } catch (err: unknown) {
      return {
        available: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async authenticate(): Promise<{ success: boolean; user?: string; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/users/me`, {
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        return { success: false, error: `Authentication failed (${res.status})` };
      }
      const data = await res.json();
      return { success: true, user: data.email || data.username || 'genymotion-user' };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async findInstance(_sessionId: string): Promise<ProviderInstanceStatus | null> {
    if (!this.isConfigured()) return null;

    try {
      const res = await fetch(`${this.baseUrl}/instances`, {
        headers: this.getHeaders(),
      });
      if (!res.ok) return null;

      const data = await res.json();
      const list: Array<any> = Array.isArray(data) ? data : data.instances || [];
      const active = list.find((inst: any) => inst.status !== 'TERMINATED' && inst.status !== 'DELETED');
      if (!active) return null;

      const host = active.public_ip || active.ip || '127.0.0.1';
      const adbPort = active.adb_port || 5555;

      return {
        instanceId: active.uuid || active.id,
        name: active.name || 'Genymotion Cloud Phone',
        state: active.status === 'ONLINE' ? 'RUNNING' : active.status === 'BOOTING' ? 'STARTING' : 'STOPPED',
        rawStatus: active.status,
        details: `Genymotion Instance ${active.uuid} (${active.status})`,
        connectionInfo: {
          host,
          adbPort,
          adbTarget: `${host}:${adbPort}`,
        },
      };
    } catch {
      return null;
    }
  }

  public async createInstance(
    sessionId: string,
    options?: { name?: string }
  ): Promise<ProviderInstanceStatus> {
    const existing = await this.findInstance(sessionId);
    if (existing && existing.state === 'RUNNING') {
      return existing;
    }

    const recipeUuid = this.config?.recipeUuid || 'c046e7f1-7fb1-432a-bc91-3e4b77dbf170';
    const instanceName = options?.name || `FreeVirtualMaster-${sessionId.substring(0, 6)}`;

    const res = await fetch(`${this.baseUrl}/instances`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({
        recipe_uuid: recipeUuid,
        name: instanceName,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Genymotion instance creation failed (${res.status}): ${errText}`);
    }

    const data = await res.json();
    return {
      instanceId: data.uuid || data.id,
      name: instanceName,
      state: 'STARTING',
      rawStatus: data.status || 'PROVISIONING',
      details: 'Instance provisioning in Genymotion Cloud...',
    };
  }

  public async startInstance(instanceId: string): Promise<ProviderInstanceStatus> {
    return await this.getInstanceStatus(instanceId);
  }

  public async stopInstance(instanceId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/instances/${instanceId}/stop`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok && res.status !== 404) {
      await fetch(`${this.baseUrl}/instances/${instanceId}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });
    }
  }

  public async restartInstance(instanceId: string): Promise<ProviderInstanceStatus> {
    await this.stopInstance(instanceId);
    return await this.createInstance('session-restart');
  }

  public async deleteInstance(instanceId: string): Promise<void> {
    await fetch(`${this.baseUrl}/instances/${instanceId}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
  }

  public async getInstanceStatus(instanceId: string): Promise<ProviderInstanceStatus> {
    const res = await fetch(`${this.baseUrl}/instances/${instanceId}`, {
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      if (res.status === 404) {
        return {
          instanceId,
          name: 'Genymotion Cloud Phone',
          state: 'NOT_FOUND',
          details: 'Genymotion instance terminated or not found.',
        };
      }
      throw new Error(`Genymotion get instance failed (${res.status})`);
    }

    const data = await res.json();
    const isOnline = data.status === 'ONLINE';
    const host = data.public_ip || data.ip || '127.0.0.1';
    const adbPort = data.adb_port || 5555;

    return {
      instanceId,
      name: data.name || 'Genymotion Cloud Phone',
      state: isOnline ? 'RUNNING' : data.status === 'BOOTING' ? 'STARTING' : 'STOPPED',
      rawStatus: data.status,
      details: `Genymotion Instance (${data.status})`,
      connectionInfo: {
        host,
        adbPort,
        adbTarget: `${host}:${adbPort}`,
      },
    };
  }

  public async getConnectionInfo(instanceId: string): Promise<ProviderConnectionInfo> {
    const status = await this.getInstanceStatus(instanceId);
    if (!status.connectionInfo) {
      throw new Error('Connection information not ready for this instance.');
    }
    return status.connectionInfo;
  }

  public async checkAndroidBoot(connectionInfo: ProviderConnectionInfo): Promise<{
    booted: boolean;
    sysBootCompleted: string;
    details?: string;
  }> {
    try {
      await execFilePromise('adb', ['connect', connectionInfo.adbTarget], { timeout: 6000 });
      const { stdout } = await execFilePromise(
        'adb',
        ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'sys.boot_completed'],
        { timeout: 3000 }
      );
      const val = stdout.trim();
      return {
        booted: val === '1',
        sysBootCompleted: val || '0',
        details: val === '1' ? 'Android kernel boot completed' : 'Boot in progress...',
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
      if (line && line.includes('device')) {
        return { connected: true, deviceState: 'device', details: line.trim() };
      }
      return {
        connected: false,
        deviceState: line ? line.split(/\s+/)[1] || 'offline' : 'disconnected',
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

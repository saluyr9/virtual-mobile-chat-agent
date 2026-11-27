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
 * DockerRemoteProvider
 * Manages Redroid Android AOSP containers via standard Docker Engine REST API (v1.41+).
 * Compatible with Oracle Cloud Always Free ARM (Ampere A1), Hetzner, DigitalOcean, or private home Linux servers.
 */
export class DockerRemoteProvider implements IAndroidHostingProvider {
  public id = 'docker_remote';
  public name = 'Docker Engine Remote API (Redroid)';
  public category: ProviderCategory = 'provisioner';
  public providerType: ProviderType = 'docker_remote';
  public description =
    'Direct programmatic lifecycle management of Redroid Android containers via Docker REST API. Ideal for Oracle Cloud Always Free ARM instances or standard Linux servers.';

  public capabilities: ProviderCapabilities = {
    category: 'provisioner',
    supportsContainerExecution: true,
    supportsApiProvisioning: true,
    supportsLifecycleControl: true,
    supportsScreenStreaming: true,
    supportsPersistentStorage: true,
    isFreeTierAvailable: true,
    freeTierDetails:
      'Genuinely free forever on Oracle Cloud Infrastructure (OCI) Always-Free Ampere A1 (up to 4 ARM OCPUs, 24 GB RAM, 200 GB SSD) or a home Linux PC. Standard Docker Engine REST API enabled.',
    requiredKernelFeatures: ['binder_linux or binderfs', 'ashmem_linux (optional on kernel 5.4+)', 'Docker Engine 20.10+'],
  };

  private config: ProviderConfig | null = null;

  constructor(initialConfig?: ProviderConfig) {
    if (initialConfig) {
      this.config = initialConfig;
    } else {
      const dockerHost = process.env.DOCKER_HOST_URL || process.env.REDROID_DOCKER_HOST || null;
      const adbHost = process.env.REDROID_HOST || process.env.ANDROID_CLOUD_HOST || null;
      if (dockerHost) {
        this.config = {
          providerType: 'docker_remote',
          endpointUrl: dockerHost,
          host: adbHost ? adbHost.split(':')[0] : dockerHost.replace(/^https?:\/\//, '').split(':')[0],
          adbPort: adbHost && adbHost.includes(':') ? parseInt(adbHost.split(':')[1], 10) : 5555,
          apiToken: process.env.DOCKER_API_TOKEN || undefined,
        };
      }
    }
  }

  public isConfigured(): boolean {
    return !!(this.config && this.config.endpointUrl);
  }

  public getConfig(): ProviderConfig | null {
    return this.config;
  }

  public async configure(config: Partial<ProviderConfig> = {}): Promise<void> {
    const c = config || {};
    let endpointUrl = c.endpointUrl || this.config?.endpointUrl || '';
    if (endpointUrl) {
      const vEndpoint = ConfigValidator.validateDockerEndpoint(endpointUrl);
      if (!vEndpoint.valid) {
        throw new Error(`Invalid Docker endpoint: ${vEndpoint.error}`);
      }
      endpointUrl = vEndpoint.normalizedUrl || endpointUrl;
    }

    let host = c.host || this.config?.host || (endpointUrl ? endpointUrl.replace(/^https?:\/\//, '').split(':')[0] : '127.0.0.1');
    if (host) {
      const vHost = ConfigValidator.validateHost(host);
      if (!vHost.valid) {
        throw new Error(`Invalid host: ${vHost.error}`);
      }
      host = vHost.cleanHost || host;
    }

    this.config = {
      providerType: 'docker_remote',
      endpointUrl,
      host,
      adbPort: c.adbPort || this.config?.adbPort || 5555,
      apiToken: c.apiToken !== undefined ? c.apiToken : this.config?.apiToken,
      autoStartOnBoot: c.autoStartOnBoot !== undefined ? c.autoStartOnBoot : true,
      updatedAt: Date.now(),
    };
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.config?.apiToken) {
      headers['Authorization'] = `Bearer ${this.config.apiToken}`;
      headers['X-API-Key'] = this.config.apiToken;
    }
    return headers;
  }

  private getBaseUrl(): string {
    if (!this.config?.endpointUrl) {
      throw new Error('Docker Remote Provider endpoint URL is not configured.');
    }
    let url = this.config.endpointUrl.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = `http://${url}`;
    }
    return url.replace(/\/+$/, '');
  }

  public async checkAvailability(): Promise<{ available: boolean; error?: string; latencyMs?: number }> {
    if (!this.isConfigured()) {
      return { available: false, error: 'Docker host endpoint URL is not configured.' };
    }
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${this.getBaseUrl()}/version`, {
        headers: this.getHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        return { available: false, error: `Docker daemon returned HTTP ${res.status}: ${res.statusText}` };
      }
      const data = await res.json();
      return {
        available: true,
        latencyMs: Date.now() - start,
      };
    } catch (err: unknown) {
      return {
        available: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async authenticate(): Promise<{ success: boolean; user?: string; error?: string }> {
    const avail = await this.checkAvailability();
    if (!avail.available) {
      return { success: false, error: avail.error };
    }
    return { success: true, user: 'docker-daemon' };
  }

  public async findInstance(_sessionId: string): Promise<ProviderInstanceStatus | null> {
    if (!this.isConfigured()) return null;

    try {
      const res = await fetch(`${this.getBaseUrl()}/containers/json?all=1`, {
        headers: this.getHeaders(),
      });
      if (!res.ok) return null;

      const containers: Array<{
        Id: string;
        Names: string[];
        State: string;
        Status: string;
        Created: number;
      }> = await res.json();

      const target = containers.find((c) =>
        c.Names.some((n) => n.includes('virtual-master-redroid') || n.includes('redroid'))
      );

      if (!target) return null;

      const host = this.config?.host || '127.0.0.1';
      const adbPort = this.config?.adbPort || 5555;

      return {
        instanceId: target.Id,
        name: target.Names[0].replace(/^\//, ''),
        state: target.State.toLowerCase() === 'running' ? 'RUNNING' : 'STOPPED',
        rawStatus: target.Status,
        createdAt: target.Created * 1000,
        details: `Container ${target.Id.substring(0, 12)} (${target.Status})`,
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
    options?: { name?: string; memoryMb?: number; arch?: 'x86_64' | 'arm64' }
  ): Promise<ProviderInstanceStatus> {
    const existing = await this.findInstance(sessionId);
    if (existing) {
      if (existing.state === 'STOPPED') {
        return await this.startInstance(existing.instanceId);
      }
      return existing;
    }

    const containerName = options?.name || 'virtual-master-redroid';
    const isArm = options?.arch === 'arm64' || process.arch === 'arm64';
    const imageName = isArm ? 'redroid/redroid:13.0.0-arm64' : 'redroid/redroid:13.0.0-latest';

    const createPayload = {
      Image: imageName,
      Cmd: [
        'androidboot.hardware=mt6885',
        'ro.secure=0',
        'ro.boot.hwc=drm_minigbm',
        'ro.opengles.version=196610',
        'androidboot.redroid_width=1080',
        'androidboot.redroid_height=2400',
        'androidboot.redroid_dpi=420',
        'androidboot.redroid_net_ndns=8.8.8.8',
      ],
      ExposedPorts: {
        '5555/tcp': {},
      },
      HostConfig: {
        Privileged: true,
        PortBindings: {
          '5555/tcp': [{ HostPort: '5555' }],
        },
        Binds: ['/var/data/virtual_master_android:/data'],
        RestartPolicy: {
          Name: 'always',
        },
        Memory: (options?.memoryMb || 4096) * 1024 * 1024,
      },
    };

    let res = await fetch(`${this.getBaseUrl()}/containers/create?name=${encodeURIComponent(containerName)}`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(createPayload),
    });

    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('No such image') || res.status === 404) {
        // Automatically pull image
        await fetch(`${this.getBaseUrl()}/images/create?fromImage=${encodeURIComponent(imageName)}`, {
          method: 'POST',
          headers: this.getHeaders(),
        });
        // Retry container creation
        res = await fetch(`${this.getBaseUrl()}/containers/create?name=${encodeURIComponent(containerName)}`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify(createPayload),
        });
        if (!res.ok) {
          throw new Error(`Failed to create Redroid container after image pull: ${await res.text()}`);
        }
      } else {
        throw new Error(`Failed to create Redroid container via Docker API (${res.status}): ${errText}`);
      }
    }

    const data = await res.json();
    const instanceId = data.Id;

    // Immediately start instance
    return await this.startInstance(instanceId);
  }

  public async startInstance(instanceId: string): Promise<ProviderInstanceStatus> {
    const res = await fetch(`${this.getBaseUrl()}/containers/${instanceId}/start`, {
      method: 'POST',
      headers: this.getHeaders(),
    });

    if (!res.ok && res.status !== 304) {
      const errText = await res.text();
      throw new Error(`Failed to start container ${instanceId}: ${errText}`);
    }

    return await this.getInstanceStatus(instanceId);
  }

  public async stopInstance(instanceId: string): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/containers/${instanceId}/stop?t=10`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok && res.status !== 304) {
      const errText = await res.text();
      throw new Error(`Failed to stop container: ${errText}`);
    }
  }

  public async restartInstance(instanceId: string): Promise<ProviderInstanceStatus> {
    const res = await fetch(`${this.getBaseUrl()}/containers/${instanceId}/restart?t=10`, {
      method: 'POST',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Failed to restart container: ${errText}`);
    }
    return await this.getInstanceStatus(instanceId);
  }

  public async deleteInstance(instanceId: string): Promise<void> {
    const res = await fetch(`${this.getBaseUrl()}/containers/${instanceId}?force=true`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    if (!res.ok && res.status !== 404) {
      const errText = await res.text();
      throw new Error(`Failed to delete container: ${errText}`);
    }
  }

  public async getInstanceStatus(instanceId: string): Promise<ProviderInstanceStatus> {
    const res = await fetch(`${this.getBaseUrl()}/containers/${instanceId}/json`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      if (res.status === 404) {
        return {
          instanceId,
          name: 'virtual-master-redroid',
          state: 'NOT_FOUND',
          details: 'Container not found on Docker host.',
        };
      }
      throw new Error(`Docker inspect failed (${res.status})`);
    }

    const data = await res.json();
    const isRunning = data.State?.Running === true;
    const host = this.config?.host || '127.0.0.1';
    const adbPort = this.config?.adbPort || 5555;

    return {
      instanceId,
      name: (data.Name || 'virtual-master-redroid').replace(/^\//, ''),
      state: isRunning ? 'RUNNING' : 'STOPPED',
      rawStatus: data.State?.Status || 'unknown',
      details: `Container ${instanceId.substring(0, 12)} (${data.State?.Status})`,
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
      const host = this.config?.host || '127.0.0.1';
      const adbPort = this.config?.adbPort || 5555;
      return { host, adbPort, adbTarget: `${host}:${adbPort}` };
    }
    return status.connectionInfo;
  }

  public async checkAndroidBoot(connectionInfo: ProviderConnectionInfo): Promise<{
    booted: boolean;
    sysBootCompleted: string;
    details?: string;
  }> {
    try {
      await execFilePromise('adb', ['connect', connectionInfo.adbTarget], { timeout: 5000 });
      const { stdout } = await execFilePromise(
        'adb',
        ['-s', connectionInfo.adbTarget, 'shell', 'getprop', 'sys.boot_completed'],
        { timeout: 3000 }
      );
      const val = stdout.trim();
      return {
        booted: val === '1',
        sysBootCompleted: val || '0',
        details: val === '1' ? 'Android kernel boot completed (sys.boot_completed=1)' : 'Boot in progress...',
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
      const line = stdout
        .split('\n')
        .slice(1)
        .find((l) => l.includes(connectionInfo.adbTarget));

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

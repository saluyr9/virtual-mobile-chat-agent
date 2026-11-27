/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RealAndroidDevice,
  AdbConnectResult,
  AndroidSystemStage,
  PipelineTestResult,
  VirtualInstance,
  InstanceLifecycleState,
  AndroidApp,
  ReconnectDiagnosticResult,
} from '../types/android';
import { storageService } from './storageService';
import { authService } from './authService';

type Listener = () => void;


const SESSION_STORAGE_KEY = 'fvm_user_device_session_id';

function getOrCreateSessionId(): string {
  try {
    const existing = localStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && existing.length > 5) return existing;
    const newId = 'fvm-user-' + Math.random().toString(36).substring(2, 12);
    localStorage.setItem(SESSION_STORAGE_KEY, newId);
    return newId;
  } catch {
    return 'fvm-user-fallback';
  }
}

class DeviceService {
  private listeners: Set<Listener> = new Set();
  private sessionId: string = getOrCreateSessionId();
  private virtualInstance: VirtualInstance | null = null;
  private activeDevice: RealAndroidDevice | null = null;
  private currentStage: AndroidSystemStage = 'WAITING_FOR_AGENT';
  private lifecycleState: InstanceLifecycleState = 'INITIALIZING';
  private stageDetails: string = 'Initializing virtual Android session...';
  private isConnecting: boolean = false;
  private connectionError: string | null = null;
  private agentConnected: boolean = false;

  private async apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
    const headers = {
      ...authService.getAuthHeaders(),
      ...(options.headers || {}),
    };
    return fetch(url, { ...options, headers });
  }
  private pairingToken: string = 'fvm-master-token-auto';
  private tokenExpiresAt: number = Date.now() + 1000 * 60 * 60 * 6;
  private webControllerUrl: string = typeof window !== 'undefined' ? window.location.origin : '';
  private pollTimer: NodeJS.Timeout | null = null;
  private cachedApps: AndroidApp[] = [];
  private latestDiagnostic: ReconnectDiagnosticResult | null = null;
  private hasAttemptedAutoStart: boolean = false;

  constructor() {
    this.startPolling();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach(cb => cb());
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getInstance(): VirtualInstance | null {
    return this.virtualInstance;
  }

  public getLifecycleState(): InstanceLifecycleState {
    if (this.isOnline()) return 'READY';
    return this.virtualInstance?.state || this.lifecycleState;
  }

  public getActiveDevice(): RealAndroidDevice | null {
    return this.activeDevice;
  }

  public getSystemStage(): AndroidSystemStage {
    return this.currentStage;
  }

  public getStageDetails(): string {
    return this.virtualInstance?.statusMessage || this.stageDetails;
  }

  public isAgentConnected(): boolean {
    return this.agentConnected;
  }

  public getPairingToken(): string {
    return this.pairingToken;
  }

  public getTokenExpiresAt(): number {
    return this.tokenExpiresAt;
  }

  public getWebControllerUrl(): string {
    return this.webControllerUrl;
  }

  public getPairingInfo(): { token: string; tokenExpiresAt: number; webControllerUrl: string } {
    return {
      token: this.pairingToken,
      tokenExpiresAt: this.tokenExpiresAt,
      webControllerUrl: this.webControllerUrl,
    };
  }

  public isOnline(): boolean {
    return (
      (this.currentStage === 'ANDROID_ONLINE' || this.virtualInstance?.state === 'READY') &&
      !!this.activeDevice &&
      this.activeDevice.bootCompleted
    );
  }

  public getConnectingStatus(): { isConnecting: boolean; error: string | null } {
    return { isConnecting: this.isConnecting, error: this.connectionError };
  }

  public async refreshDevices(): Promise<void> {
    try {
      // 1. Check Virtual Instance Session (Pluggable Provider state machine)
      const sessionRes = await this.apiFetch(`/api/device/session?sessionId=${encodeURIComponent(this.sessionId)}`);
      const sessionData = await sessionRes.json();
      if (sessionData.success && sessionData.instance) {
        this.virtualInstance = sessionData.instance;
        this.lifecycleState = sessionData.instance.state;
        if (sessionData.instance.device) {
          this.activeDevice = sessionData.instance.device;
          this.currentStage = sessionData.instance.device.bootCompleted ? 'ANDROID_ONLINE' : 'ANDROID_BOOTING';
          this.stageDetails = sessionData.instance.statusMessage;
          this.connectionError = null;
          this.notify();
          return;
        }
      }

      // 2. Query status health
      const healthRes = await this.apiFetch('/api/status/health');
      const healthData = await healthRes.json();

      if (healthData.success) {
        this.currentStage = healthData.stage;
        this.stageDetails = healthData.details || '';
        this.agentConnected = healthData.agent?.connected || false;
        if (healthData.pairing?.token) {
          this.pairingToken = healthData.pairing.token;
        }
        if (healthData.pairing?.tokenExpiresAt) {
          this.tokenExpiresAt = healthData.pairing.tokenExpiresAt;
        }
        if (healthData.pairing?.webControllerUrl) {
          this.webControllerUrl = healthData.pairing.webControllerUrl;
        }

        if (healthData.device && healthData.stage === 'ANDROID_ONLINE') {
          this.activeDevice = healthData.device;
          this.lifecycleState = 'READY';
          this.connectionError = null;
          this.notify();
          return;
        }
      }

      // 3. Direct ADB devices check
      const res = await this.apiFetch('/api/adb/devices');
      const data = await res.json();

      if (data.devices && data.devices.length > 0) {
        const candidate = data.devices.find((d: { state: string }) => d.state === 'device') || data.devices[0];
        const verifyRes = await this.apiFetch(`/api/adb/verify?deviceId=${encodeURIComponent(candidate.id)}`);
        const verifyData = await verifyRes.json();

        if (verifyData.verified && verifyData.device) {
          this.activeDevice = verifyData.device;
          this.currentStage = verifyData.device.bootCompleted ? 'ANDROID_ONLINE' : 'ANDROID_BOOTING';
          this.lifecycleState = verifyData.device.bootCompleted ? 'READY' : 'WAITING_FOR_BOOT';
          this.stageDetails = verifyData.device.details;
          this.connectionError = null;
        } else {
          this.activeDevice = null;
          if (verifyData.error) {
            this.connectionError = verifyData.error;
            this.currentStage = 'CONNECTION_FAILED';
            this.lifecycleState = 'ERROR';
            this.stageDetails = verifyData.error;
          }
        }
      } else {
        if (!this.agentConnected) {
          this.activeDevice = null;
          this.currentStage = 'WAITING_FOR_AGENT';
          this.lifecycleState = 'STANDBY';
          this.stageDetails = 'Virtual phone initialized. Standby awaiting runtime connection.';
        }
      }

      // 4. Automated Startup Execution (Requirement 6):
      // When opening FREE VIRTUAL MASTER, automatically authenticate, find/start/provision instance, poll boot, and connect stream.
      if (!this.hasAttemptedAutoStart && !this.isConnecting && (!this.activeDevice || !this.activeDevice.bootCompleted)) {
        try {
          const provRes = await this.apiFetch('/api/providers/active');
          const provData = await provRes.json();
          if (provData.success && provData.activeProvider?.isConfigured) {
            this.hasAttemptedAutoStart = true;
            this.triggerAutoStartup().catch(() => {});
          }
        } catch {}
      }
    } catch {
      this.activeDevice = null;
      this.currentStage = 'WAITING_FOR_AGENT';
      this.lifecycleState = 'STANDBY';
      this.stageDetails = 'Connecting to Virtual Master controller...';
    }
    this.notify();
  }

  public getLatestDiagnostic(): ReconnectDiagnosticResult | null {
    return this.latestDiagnostic;
  }

  public async reconnectInstance(): Promise<ReconnectDiagnosticResult | null> {
    this.isConnecting = true;
    this.notify();
    try {
      const res = await this.apiFetch('/api/device/reconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId }),
      });
      const data = await res.json();
      if (data.diagnostic) {
        this.latestDiagnostic = data.diagnostic;
      }
      await this.refreshDevices();
      return data.diagnostic || null;
    } catch {
      return null;
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async configureCloudHost(host: string): Promise<ReconnectDiagnosticResult | null> {
    this.isConnecting = true;
    this.notify();
    try {
      const res = await this.apiFetch('/api/device/configure-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId, host }),
      });
      const data = await res.json();
      if (data.diagnostic) {
        this.latestDiagnostic = data.diagnostic;
      }
      await this.refreshDevices();
      return data.diagnostic || null;
    } catch {
      return null;
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async startInstance(): Promise<boolean> {
    this.isConnecting = true;
    this.notify();
    try {
      const res = await this.apiFetch('/api/device/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId }),
      });
      const data = await res.json();
      if (data.instance) {
        this.virtualInstance = data.instance;
        this.lifecycleState = data.instance.state;
      }
      await this.refreshDevices();
      return true;
    } catch {
      return false;
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async getApps(): Promise<AndroidApp[]> {
    try {
      const res = await this.apiFetch('/api/device/apps');
      const data = await res.json();
      if (data.apps && Array.isArray(data.apps)) {
        this.cachedApps = data.apps;
        return data.apps;
      }
    } catch {}
    return this.cachedApps;
  }

  public async getAppsFull(): Promise<{
    apps: AndroidApp[];
    isLiveDevice: boolean;
    adbError: string | null;
  }> {
    try {
      const res = await this.apiFetch('/api/device/apps');
      const data = await res.json();
      if (data.apps && Array.isArray(data.apps)) {
        this.cachedApps = data.apps;
        return {
          apps: data.apps,
          isLiveDevice: !!data.isLiveDevice,
          adbError: data.adbError || null,
        };
      }
    } catch {}
    return {
      apps: this.cachedApps,
      isLiveDevice: false,
      adbError: 'Could not contact device API',
    };
  }


  public async launchApp(appSpec: {
    packageName: string;
    activity?: string;
    action?: string;
    uri?: string;
  }): Promise<{ success: boolean; output: string }> {
    try {
      const res = await this.apiFetch('/api/device/launch-app', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...appSpec,
          deviceId: this.activeDevice?.id,
        }),
      });
      return await res.json();
    } catch (err: unknown) {
      return {
        success: false,
        output: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async regenerateToken(): Promise<{ token: string; expiresAt: number; quickMobileCommand: string }> {
    try {
      const res = await this.apiFetch('/api/agent/regenerate-token', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        this.pairingToken = data.token;
        this.tokenExpiresAt = data.tokenExpiresAt;
        this.notify();
        return data;
      }
    } catch {}
    return { token: this.pairingToken, expiresAt: this.tokenExpiresAt, quickMobileCommand: '' };
  }

  public async revokeAgent(): Promise<boolean> {
    try {
      const res = await this.apiFetch('/api/agent/revoke', { method: 'POST' });
      const data = await res.json();
      await this.refreshDevices();
      return data.success === true;
    } catch {
      return false;
    }
  }

  public async getInstallerScript(): Promise<string> {
    try {
      const res = await this.apiFetch('/api/agent/script');
      const data = await res.json();
      return data.script || '';
    } catch {
      return '';
    }
  }

  public async testFullPipeline(): Promise<PipelineTestResult> {
    try {
      const res = await this.apiFetch('/api/test/pipeline');
      const data = await res.json();
      return data as PipelineTestResult;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        overallSuccess: false,
        timestamp: Date.now(),
        stage: 'CONNECTION_FAILED',
        summary: 'Network request error during pipeline test: ' + msg,
        steps: [
          {
            id: 'error',
            name: 'Pipeline Execution Error',
            description: 'Failed to query test endpoint',
            status: 'FAIL',
            details: msg,
          },
        ],
      };
    }
  }

  public async testConnection(host: string, port: string): Promise<{ success: boolean; message: string; stage?: AndroidSystemStage }> {
    try {
      const res = await this.apiFetch('/api/adb/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: host.trim(), port: port.trim() }),
      });
      const data = await res.json();
      if (data.success && data.verifiedDevice) {
        return {
          success: true,
          stage: data.stage || 'ANDROID_ONLINE',
          message: `Connection successful! Detected ${data.verifiedDevice.model} (Android ${data.verifiedDevice.androidVersion}).`,
        };
      } else {
        return {
          success: false,
          stage: data.stage || 'CONNECTION_FAILED',
          message: data.error || data.output || 'Could not connect to target.',
        };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, stage: 'CONNECTION_FAILED', message: 'Network request error: ' + msg };
    }
  }

  public async connectTarget(host: string, port: string): Promise<AdbConnectResult> {
    this.isConnecting = true;
    this.connectionError = null;
    this.notify();

    try {
      const res = await this.apiFetch('/api/adb/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: host.trim(), port: port.trim() }),
      });
      const data = await res.json();

      if (data.success && data.verifiedDevice) {
        this.activeDevice = data.verifiedDevice;
        this.currentStage = data.stage || 'ANDROID_ONLINE';
        this.lifecycleState = 'READY';
        this.stageDetails = data.verifiedDevice.details;
        storageService.saveLastTarget(host, port);
        this.connectionError = null;
        this.notify();
        return data;
      } else {
        this.activeDevice = null;
        this.currentStage = data.stage || 'CONNECTION_FAILED';
        const err = data.error || data.output || 'Device connected but failed boot verification or is unauthorized.';
        this.connectionError = err;
        this.stageDetails = err;
        this.notify();
        return { success: false, target: `${host}:${port}`, output: data.output || '', error: err, stage: this.currentStage };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.connectionError = 'Network error: ' + msg;
      this.currentStage = 'CONNECTION_FAILED';
      this.activeDevice = null;
      this.notify();
      return { success: false, target: `${host}:${port}`, output: '', error: msg, stage: 'CONNECTION_FAILED' };
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async disconnectTarget(): Promise<void> {
    if (!this.activeDevice) return;
    try {
      await this.apiFetch('/api/adb/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: this.activeDevice.id }),
      });
    } catch {}
    this.activeDevice = null;
    this.currentStage = 'WAITING_FOR_AGENT';
    this.lifecycleState = 'STANDBY';
    this.stageDetails = 'Disconnected.';
    this.notify();
  }

  public async sendKeyEvent(keycode: number): Promise<boolean> {
    if (!this.isOnline()) return false;
    try {
      const res = await this.apiFetch('/api/adb/input/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keycode, deviceId: this.activeDevice?.id }),
      });
      const data = await res.json();
      return data.success === true;
    } catch {
      return false;
    }
  }

  public async sendTap(x: number, y: number): Promise<boolean> {
    try {
      const res = await this.apiFetch('/api/adb/input/tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x, y, deviceId: this.activeDevice?.id }),
      });
      const data = await res.json();
      return data.success === true;
    } catch {
      return false;
    }
  }

  public async sendSwipe(x1: number, y1: number, x2: number, y2: number, duration: number = 250): Promise<boolean> {
    try {
      const res = await this.apiFetch('/api/adb/input/swipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x1, y1, x2, y2, duration, deviceId: this.activeDevice?.id }),
      });
      const data = await res.json();
      return data.success === true;
    } catch {
      return false;
    }
  }

  public async fetchProviders(): Promise<any[]> {
    try {
      const res = await this.apiFetch('/api/providers');
      const data = await res.json();
      return data.providers || [];
    } catch {
      return [];
    }
  }

  public async fetchActiveProvider(): Promise<any | null> {
    try {
      const res = await this.apiFetch('/api/providers/active');
      const data = await res.json();
      return data.activeProvider || null;
    } catch {
      return null;
    }
  }

  public async selectActiveProvider(providerId: string): Promise<boolean> {
    try {
      this.hasAttemptedAutoStart = false;
      const res = await this.apiFetch('/api/providers/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId }),
      });
      const data = await res.json();
      this.notify();
      return !!data.success;
    } catch {
      return false;
    }
  }

  public async configureProvider(providerId: string, config: any): Promise<any> {
    try {
      this.hasAttemptedAutoStart = false;
      const res = await this.apiFetch(`/api/providers/${encodeURIComponent(providerId)}/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      this.notify();
      return data;
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async testProvider(providerId: string): Promise<any> {
    try {
      const res = await this.apiFetch(`/api/providers/${encodeURIComponent(providerId)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      return await res.json();
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async triggerAutoStartup(): Promise<any> {
    this.isConnecting = true;
    this.notify();
    try {
      const res = await this.apiFetch('/api/providers/autostart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.sessionId }),
      });
      const data = await res.json();
      if (data.device) {
        this.activeDevice = data.device;
        this.currentStage = 'ANDROID_ONLINE';
        this.lifecycleState = 'READY';
        this.stageDetails = data.device.details;
      }
      await this.refreshDevices();
      return data;
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async regeneratePairingToken(): Promise<string> {
    try {
      const res = await this.apiFetch('/api/agent/regenerate-token', { method: 'POST' });
      const data = await res.json();
      if (data.token) {
        this.pairingToken = data.token;
        this.tokenExpiresAt = data.tokenExpiresAt;
        this.notify();
        return data.token;
      }
      return this.pairingToken;
    } catch {
      return this.pairingToken;
    }
  }

  private startPolling() {
    this.refreshDevices();
    this.pollTimer = setInterval(() => this.refreshDevices(), 3500);
  }
}


export const deviceService = new DeviceService();

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AndroidSystemStage =
  | 'WAITING_FOR_AGENT'
  | 'AGENT_INSTALLING'
  | 'AGENT_CONNECTED'
  | 'DOCKER_CHECKING'
  | 'REDROID_STARTING'
  | 'ANDROID_BOOTING'
  | 'ADB_CONNECTING'
  | 'ANDROID_VERIFYING'
  | 'ANDROID_ONLINE'
  | 'CONNECTION_FAILED'
  | 'SERVER_OFFLINE';

export type InstanceLifecycleState =
  | 'INITIALIZING'
  | 'CHECKING_INSTANCE'
  | 'PROVISIONING'
  | 'STARTING_ANDROID'
  | 'WAITING_FOR_BOOT'
  | 'VERIFYING_ANDROID'
  | 'CONNECTING_STREAM'
  | 'READY'
  | 'STANDBY'
  | 'RECOVERING'
  | 'ERROR';

export interface VirtualInstance {
  id: string;
  sessionId: string;
  state: InstanceLifecycleState;
  progressPercent: number;
  statusMessage: string;
  providerId: string;
  providerName: string;
  targetAdb: string | null;
  createdAt: number;
  lastActive: number;
  device?: RealAndroidDevice | null;
  diagnostics?: {
    isGvisorSandbox?: boolean;
    binderModulePresent?: boolean;
    dockerAvailable?: boolean;
    streamFps?: number;
  };
}

export interface AndroidApp {
  id: string;
  name: string;
  packageName: string;
  activity?: string;
  action?: string;
  uri?: string;
  category?: 'system' | 'media' | 'utility' | 'tools';
  icon: string;
  description: string;
}

export interface RealAndroidDevice {
  id: string;
  state: 'device' | 'offline' | 'unauthorized';
  stage: AndroidSystemStage;
  model: string;
  androidVersion: string;
  sdkVersion: number;
  bootCompleted: boolean;
  batteryLevel?: number;
  batteryCharging?: boolean;
  resolution: { width: number; height: number };
  details: string;
  connectedAt: number;
  connectionMethod: 'agent' | 'direct_adb' | 'cloud_managed' | 'auto_local';
  agentId?: string;
  lastHeartbeat?: number;
}

export interface AdbCommandResult {
  success: boolean;
  command: string;
  output: string;
  error?: string;
  exitCode?: number;
}

export interface AdbConnectResult {
  success: boolean;
  target: string;
  output: string;
  verifiedDevice?: RealAndroidDevice;
  error?: string;
  stage?: AndroidSystemStage;
}

export interface HostDiagnostics {
  isGvisorSandbox: boolean;
  binderModulePresent: boolean;
  ashmemPresent: boolean;
  kvmPresent: boolean;
  dockerAvailable: boolean;
  stage: AndroidSystemStage;
  recommendation: string;
  agentConnected: boolean;
  agentId?: string;
  pairingToken?: string;
  tokenExpiresAt?: number;
}

export interface PipelineTestStep {
  id: string;
  name: string;
  description: string;
  status: 'PASS' | 'FAIL' | 'NOT_TESTED';
  details: string;
  latencyMs?: number;
}

export interface PipelineTestResult {
  overallSuccess: boolean;
  timestamp: number;
  stage: AndroidSystemStage;
  summary: string;
  steps: PipelineTestStep[];
}

export interface ReconnectDiagnosticResult {
  overallSuccess: boolean;
  timestamp: number;
  hostingProvider: {
    configured: boolean;
    providerId: string;
    providerName: string;
    targetHost: string | null;
    details: string;
  };
  containerStatus: {
    running: boolean;
    status: 'RUNNING' | 'STOPPED' | 'NOT_PROVISIONED' | 'EXTERNAL_UNKNOWN';
    details: string;
  };
  bootStatus: {
    sysBootCompleted: boolean;
    status: 'BOOTED' | 'BOOTING' | 'OFFLINE';
    details: string;
  };
  adbStatus: {
    connected: boolean;
    state: string;
    target: string | null;
    details: string;
  };
  streamStatus: {
    active: boolean;
    fps: number;
    details: string;
  };
  environmentConstraints: {
    isGvisorSandbox: boolean;
    kvmPresent: boolean;
    binderPresent: boolean;
    ashmemPresent: boolean;
    dockerAvailable: boolean;
    explanation: string;
  };
  lastError: string | null;
  reconnectResult: 'CONNECTED' | 'BOOTING' | 'NO_PROVIDER_CONFIGURED' | 'HOST_UNREACHABLE' | 'STANDBY';
  device?: RealAndroidDevice | null;
}

export interface MobileWizardStep {
  id: number;
  title: string;
  description: string;
  command?: string;
  expectedOutput: string;
  failureFix: string;
  tip?: string;
}


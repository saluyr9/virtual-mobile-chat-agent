/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ProviderType =
  | 'oracle_cloud'
  | 'docker_remote'
  | 'genymotion_cloud'
  | 'remote_adb'
  | 'outbound_agent';

export interface ProviderConnectionInfo {
  host: string;
  adbPort: number;
  adbTarget: string; // "host:port"
  webrtcPort?: number;
  ssl?: boolean;
}

export interface ProviderInstanceStatus {
  instanceId: string;
  name: string;
  state: 'RUNNING' | 'STOPPED' | 'CREATING' | 'STARTING' | 'ERROR' | 'NOT_FOUND';
  rawStatus?: string;
  uptimeSeconds?: number;
  createdAt?: number;
  details?: string;
  connectionInfo?: ProviderConnectionInfo;
  diagnostics?: Record<string, unknown>;
}

export type ProviderCategory = 'provisioner' | 'connection_only';

export interface ProviderCapabilities {
  category: ProviderCategory;
  supportsContainerExecution: boolean;
  supportsApiProvisioning: boolean;
  supportsLifecycleControl: boolean; // start, stop, restart, delete
  supportsScreenStreaming: boolean;
  supportsPersistentStorage: boolean;
  isFreeTierAvailable: boolean;
  freeTierDetails: string;
  requiredKernelFeatures: string[];
}

export interface ProviderConfig {
  providerType: ProviderType;
  endpointUrl?: string;
  apiToken?: string;
  username?: string;
  password?: string;
  recipeUuid?: string; // For Genymotion
  dockerCertPath?: string;
  host?: string;
  adbPort?: number;
  customHeaders?: Record<string, string>;
  autoStartOnBoot?: boolean;
  updatedAt?: number;

  // Oracle Cloud Infrastructure (OCI) Credentials & Shape Settings
  tenancyOcid?: string;
  userOcid?: string;
  fingerprint?: string;
  privateKey?: string;
  region?: string;
  compartmentOcid?: string;
  availabilityDomain?: string;
  subnetOcid?: string;
  ociShape?: string; // e.g. "VM.Standard.A1.Flex"
  ocpus?: number; // 1-4 for Always Free
  memoryInGBs?: number; // 1-24 for Always Free

  // Docker TLS Mutual Authentication & Security
  tlsCaCert?: string;
  tlsClientCert?: string;
  tlsClientKey?: string;
  authMethod?: 'oci_api' | 'docker_tls' | 'docker_token' | 'outbound_agent';
}

export interface IAndroidHostingProvider {
  id: string;
  name: string;
  category: ProviderCategory;
  providerType: ProviderType;
  description: string;
  capabilities: ProviderCapabilities;

  isConfigured(): boolean;
  getConfig(): ProviderConfig | null;
  configure(config: Partial<ProviderConfig>): Promise<void>;
  checkAvailability(): Promise<{ available: boolean; error?: string; latencyMs?: number }>;
  authenticate(): Promise<{ success: boolean; user?: string; error?: string }>;
  findInstance(sessionId: string): Promise<ProviderInstanceStatus | null>;
  createInstance(
    sessionId: string,
    options?: { name?: string; memoryMb?: number; arch?: 'x86_64' | 'arm64' }
  ): Promise<ProviderInstanceStatus>;
  startInstance(instanceId: string): Promise<ProviderInstanceStatus>;
  stopInstance(instanceId: string): Promise<void>;
  restartInstance(instanceId: string): Promise<ProviderInstanceStatus>;
  deleteInstance(instanceId: string): Promise<void>;
  getInstanceStatus(instanceId: string): Promise<ProviderInstanceStatus>;
  getConnectionInfo(instanceId: string): Promise<ProviderConnectionInfo>;
  checkAndroidBoot(connectionInfo: ProviderConnectionInfo): Promise<{
    booted: boolean;
    sysBootCompleted: string;
    details?: string;
  }>;
  checkAdb(connectionInfo: ProviderConnectionInfo): Promise<{
    connected: boolean;
    deviceState: string;
    details?: string;
  }>;
  connectScreenStreaming(connectionInfo: ProviderConnectionInfo): Promise<{
    streamReady: boolean;
    fps?: number;
    details?: string;
  }>;
}

export interface AutoStartupProgress {
  step:
    | 'AUTHENTICATING'
    | 'FINDING_INSTANCE'
    | 'PROVISIONING'
    | 'STARTING'
    | 'WAITING_BOOT'
    | 'VERIFYING_ADB'
    | 'STARTING_STREAM'
    | 'READY'
    | 'FAILED'
    | 'NEEDS_PROVIDER';
  percent: number;
  message: string;
  providerId?: string;
  instanceId?: string;
  error?: string;
  details?: Record<string, unknown>;
}

/**
 * @file device-adapter-contract.test.ts
 * Unit tests verifying that the DeviceAdapterInterface implementation
 * conforms to all required methods, contracts, and error structures.
 */

import { MockDeviceAdapter } from '../../src/device/MockDeviceAdapter.ts';
import {
  DeviceError,
  DeviceTimeoutError,
  DeviceOfflineError,
} from '../../src/types/device.ts';

export async function runDeviceAdapterContractTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const adapter = new MockDeviceAdapter('device_test_serial_99');

  // Test 1: Device identification and status contract
  try {
    const id = await adapter.getDeviceId();
    if (id !== 'device_test_serial_99') {
      throw new Error(`Expected device ID 'device_test_serial_99', got: '${id}'`);
    }

    const info = await adapter.getDeviceInfo();
    if (!info.model || !info.androidVersion || info.sdkInt <= 0) {
      throw new Error(`Device info contract violated: ${JSON.stringify(info)}`);
    }

    const status = await adapter.getDeviceStatus();
    if (typeof status.isOnline !== 'boolean' || typeof status.batteryLevel !== 'number') {
      throw new Error(`Device status contract violated: ${JSON.stringify(status)}`);
    }

    results.push({ name: 'DeviceAdapter: Fulfills identification and status contract', passed: true });
  } catch (err: any) {
    results.push({ name: 'DeviceAdapter: Fulfills identification and status contract', passed: false, error: err.message });
  }

  // Test 2: App lifecycle (launchApp, closeApp, getInstalledPackages)
  try {
    await adapter.launchApp('com.android.settings');
    let fg = await adapter.getCurrentForegroundApp();
    if (fg.packageName !== 'com.android.settings') {
      throw new Error(`Expected foreground app to be com.android.settings, got: ${fg.packageName}`);
    }

    await adapter.closeApp('com.android.settings');
    fg = await adapter.getCurrentForegroundApp();
    if (fg.packageName === 'com.android.settings') {
      throw new Error('Expected foreground app to not be settings after closeApp');
    }

    const pkgs = await adapter.getInstalledPackages();
    if (!pkgs.includes('com.google.android.youtube') || !pkgs.includes('com.android.settings')) {
      throw new Error(`Missing expected installed packages: ${JSON.stringify(pkgs)}`);
    }

    results.push({ name: 'DeviceAdapter: Fulfills app launch, close, and package listing contract', passed: true });
  } catch (err: any) {
    results.push({ name: 'DeviceAdapter: Fulfills app launch, close, and package listing contract', passed: false, error: err.message });
  }

  // Test 3: Device Error hierarchy
  try {
    const timeoutErr = new DeviceTimeoutError('ADB response timed out', 'device_test_serial_99');
    if (!(timeoutErr instanceof DeviceError) || !timeoutErr.isRecoverable) {
      throw new Error('DeviceTimeoutError inheritance or recovery flag broken');
    }

    const offlineErr = new DeviceOfflineError('device_test_serial_99');
    if (!(offlineErr instanceof DeviceError) || offlineErr.isRecoverable) {
      throw new Error('DeviceOfflineError should be non-recoverable');
    }

    results.push({ name: 'DeviceAdapter: Conforms to DeviceError and timeout class hierarchy', passed: true });
  } catch (err: any) {
    results.push({ name: 'DeviceAdapter: Conforms to DeviceError and timeout class hierarchy', passed: false, error: err.message });
  }

  return results;
}

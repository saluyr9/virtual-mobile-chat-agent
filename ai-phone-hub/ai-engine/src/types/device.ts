/**
 * @file device.ts
 * Production-ready, provider-independent DeviceAdapterInterface.
 * Existing AI Phone Hub ADB implementations must implement this clean contract.
 */

import { ScreenDimensions, ScreenState } from './observation.ts';
import { NavButton } from './actions.ts';

export interface DeviceInfo {
  serial: string;
  model: string;
  manufacturer: string;
  androidVersion: string;
  sdkInt: number;
}

export interface DeviceStatus {
  isOnline: boolean;
  isScreenOn: boolean;
  batteryLevel: number; // 0-100
  connectionState: 'connected' | 'offline' | 'unauthorized';
}

export class DeviceError extends Error {
  public readonly deviceId: string;
  public readonly isRecoverable: boolean;

  constructor(message: string, deviceId: string, isRecoverable = true) {
    super(message);
    this.name = 'DeviceError';
    this.deviceId = deviceId;
    this.isRecoverable = isRecoverable;
  }
}

export class DeviceTimeoutError extends DeviceError {
  constructor(message: string, deviceId: string) {
    super(message, deviceId, true);
    this.name = 'DeviceTimeoutError';
  }
}

export class DeviceOfflineError extends DeviceError {
  constructor(deviceId: string) {
    super(`Device ${deviceId} is currently offline or unreachable`, deviceId, false);
    this.name = 'DeviceOfflineError';
  }
}

export interface DeviceAdapterInterface {
  /**
   * Returns device unique identifier (e.g. serial or IP:port).
   */
  getDeviceId(): Promise<string>;

  /**
   * Returns device hardware and operating system details.
   */
  getDeviceInfo(): Promise<DeviceInfo>;

  /**
   * Returns live operational state of the device.
   */
  getDeviceStatus(): Promise<DeviceStatus>;

  /**
   * Returns physical screen resolution and pixel density.
   */
  getScreenDimensions(): Promise<ScreenDimensions>;

  /**
   * Captures the full current screen state (UI hierarchy, visible texts, active package).
   */
  captureScreenState(options?: { captureScreenshot?: boolean }): Promise<ScreenState>;

  /**
   * Launches an Android application by package name.
   */
  launchApp(packageName: string, activityName?: string, stopExisting?: boolean): Promise<boolean>;

  /**
   * Force stops / closes an Android application by package name.
   */
  closeApp(packageName: string): Promise<boolean>;

  /**
   * Executes a touch tap event at physical device coordinates (x, y).
   */
  tap(x: number, y: number, durationMs?: number): Promise<boolean>;

  /**
   * Executes a swipe gesture from (startX, startY) to (endX, endY).
   */
  swipe(startX: number, startY: number, endX: number, endY: number, durationMs?: number): Promise<boolean>;

  /**
   * Types text into currently focused input field.
   */
  typeText(text: string, clearExisting?: boolean, pressEnter?: boolean, maskSensitive?: boolean): Promise<boolean>;

  /**
   * Presses an Android hardware or navigation keyevent.
   */
  pressNavButton(button: NavButton): Promise<boolean>;

  /**
   * Delays execution for durationMs.
   */
  wait(durationMs: number): Promise<void>;

  /**
   * Captures raw screenshot as base64 image string with dimensional metadata.
   */
  captureScreenshot(): Promise<{
    base64: string;
    format: 'png' | 'jpeg';
    width: number;
    height: number;
    timestamp: number;
  }>;

  /**
   * Returns current foreground package and activity.
   */
  getCurrentForegroundApp(): Promise<{ packageName: string; activityName?: string }>;

  /**
   * Returns list of all installed packages on the device.
   */
  getInstalledPackages(): Promise<string[]>;
}

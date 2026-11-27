/**
 * @file MockDeviceAdapter.ts
 * In-memory virtual Android device adapter for testing, verification suites, and simulations.
 * Implements the production DeviceAdapterInterface completely without claiming to be a real ADB daemon.
 */

import {
  DeviceAdapterInterface,
  DeviceInfo,
  DeviceStatus,
} from '../types/device.ts';
import { ScreenDimensions, ScreenState, UIElement } from '../types/observation.ts';
import { NavButton } from '../types/actions.ts';

interface AppScreen {
  packageName: string;
  activityName: string;
  title: string;
  elements: UIElement[];
}

export class MockDeviceAdapter implements DeviceAdapterInterface {
  private deviceId: string;
  private dimensions: ScreenDimensions = { width: 1080, height: 2400, densityDpi: 420 };
  private currentPackage = 'com.google.android.apps.nexuslauncher';
  private currentActivity = '.NexusLauncherActivity';
  private appRegistry: Map<string, AppScreen> = new Map();
  private textInputBuffer = '';
  private actionLog: Array<{ type: string; params: unknown; timestamp: number }> = [];
  private isOnline = true;
  private isScreenOn = true;
  private batteryLevel = 98;

  constructor(deviceId = 'emulator-5554-mock') {
    this.deviceId = deviceId;
    this.seedDefaultApps();
  }

  private seedDefaultApps(): void {
    // 1. Android Launcher / Home Screen
    this.appRegistry.set('com.google.android.apps.nexuslauncher', {
      packageName: 'com.google.android.apps.nexuslauncher',
      activityName: '.NexusLauncherActivity',
      title: 'Home Screen',
      elements: [
        {
          id: 'search_bar',
          text: 'Search apps, web...',
          bounds: { left: 54, top: 200, right: 1026, bottom: 320, centerX: 540, centerY: 260 },
          clickable: true,
          visible: true,
        },
        {
          id: 'icon_youtube',
          text: 'YouTube',
          contentDescription: 'Open YouTube',
          bounds: { left: 100, top: 500, right: 280, bottom: 680, centerX: 190, centerY: 590 },
          clickable: true,
          visible: true,
        },
        {
          id: 'icon_settings',
          text: 'Settings',
          contentDescription: 'Open Settings',
          bounds: { left: 320, top: 500, right: 500, bottom: 680, centerX: 410, centerY: 590 },
          clickable: true,
          visible: true,
        },
        {
          id: 'icon_messages',
          text: 'Messages',
          contentDescription: 'Open Messages',
          bounds: { left: 540, top: 500, right: 720, bottom: 680, centerX: 630, centerY: 590 },
          clickable: true,
          visible: true,
        },
      ],
    });

    // 2. YouTube App
    this.appRegistry.set('com.google.android.youtube', {
      packageName: 'com.google.android.youtube',
      activityName: 'com.google.android.apps.youtube.app.WatchWhileActivity',
      title: 'YouTube',
      elements: [
        {
          id: 'yt_logo',
          text: 'YouTube',
          bounds: { left: 40, top: 100, right: 260, bottom: 180, centerX: 150, centerY: 140 },
          clickable: false,
          visible: true,
        },
        {
          id: 'yt_search_btn',
          contentDescription: 'Search YouTube',
          text: 'Search',
          bounds: { left: 880, top: 100, right: 980, bottom: 180, centerX: 930, centerY: 140 },
          clickable: true,
          visible: true,
        },
        {
          id: 'yt_search_input',
          text: 'Search YouTube videos',
          bounds: { left: 120, top: 100, right: 850, bottom: 180, centerX: 485, centerY: 140 },
          clickable: true,
          visible: true,
        },
        {
          id: 'yt_video_card_1',
          text: 'Lofi Hip Hop Radio - Beats to relax/study to',
          bounds: { left: 40, top: 300, right: 1040, bottom: 700, centerX: 540, centerY: 500 },
          clickable: true,
          visible: true,
        },
        {
          id: 'yt_video_card_2',
          text: 'Jazz Piano Ambience for Relaxing & Work',
          bounds: { left: 40, top: 750, right: 1040, bottom: 1150, centerX: 540, centerY: 950 },
          clickable: true,
          visible: true,
        },
      ],
    });

    // 3. Settings App
    this.appRegistry.set('com.android.settings', {
      packageName: 'com.android.settings',
      activityName: '.SettingsHomepageActivity',
      title: 'Settings',
      elements: [
        {
          id: 'settings_title',
          text: 'Settings',
          bounds: { left: 60, top: 120, right: 350, bottom: 200, centerX: 205, centerY: 160 },
          clickable: false,
          visible: true,
        },
        {
          id: 'network_internet',
          text: 'Network & internet',
          contentDescription: 'Wi-Fi, Mobile, Hotspot',
          bounds: { left: 60, top: 300, right: 1020, bottom: 420, centerX: 540, centerY: 360 },
          clickable: true,
          visible: true,
        },
        {
          id: 'display',
          text: 'Display',
          contentDescription: 'Brightness, theme, font size',
          bounds: { left: 60, top: 440, right: 1020, bottom: 560, centerX: 540, centerY: 500 },
          clickable: true,
          visible: true,
        },
      ],
    });

    // 4. Messages App
    this.appRegistry.set('com.google.android.apps.messaging', {
      packageName: 'com.google.android.apps.messaging',
      activityName: '.ui.ConversationActivity',
      title: 'Chat with Alice',
      elements: [
        {
          id: 'chat_title',
          text: 'Alice Walker',
          bounds: { left: 160, top: 120, right: 600, bottom: 200, centerX: 380, centerY: 160 },
          clickable: false,
          visible: true,
        },
        {
          id: 'message_input_box',
          text: 'Type a message',
          bounds: { left: 40, top: 2200, right: 880, bottom: 2350, centerX: 460, centerY: 2275 },
          clickable: true,
          visible: true,
        },
        {
          id: 'send_btn',
          text: 'Send',
          contentDescription: 'Send message',
          bounds: { left: 900, top: 2200, right: 1040, bottom: 2350, centerX: 970, centerY: 2275 },
          clickable: true,
          visible: true,
        },
      ],
    });
  }

  public async getDeviceId(): Promise<string> {
    return this.deviceId;
  }

  public async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      serial: this.deviceId,
      model: 'Pixel 8 Pro Mock',
      manufacturer: 'Google',
      androidVersion: '14.0',
      sdkInt: 34,
    };
  }

  public async getDeviceStatus(): Promise<DeviceStatus> {
    return {
      isOnline: this.isOnline,
      isScreenOn: this.isScreenOn,
      batteryLevel: this.batteryLevel,
      connectionState: this.isOnline ? 'connected' : 'offline',
    };
  }

  public async getScreenDimensions(): Promise<ScreenDimensions> {
    return { ...this.dimensions };
  }

  public async getCurrentForegroundApp(): Promise<{ packageName: string; activityName?: string }> {
    return {
      packageName: this.currentPackage,
      activityName: this.currentActivity,
    };
  }

  public async getInstalledPackages(): Promise<string[]> {
    return Array.from(this.appRegistry.keys());
  }

  public async captureScreenState(options?: { captureScreenshot?: boolean }): Promise<ScreenState> {
    const app = this.appRegistry.get(this.currentPackage) || {
      packageName: this.currentPackage,
      activityName: this.currentActivity,
      title: 'Unknown Screen',
      elements: [],
    };

    const texts: string[] = [];
    app.elements.forEach((el) => {
      if (el.text) texts.push(el.text);
      if (el.contentDescription) texts.push(el.contentDescription);
    });

    if (this.textInputBuffer) {
      texts.push(this.textInputBuffer);
    }

    const screenshotData = options?.captureScreenshot
      ? await this.captureScreenshot()
      : undefined;

    return {
      timestamp: Date.now(),
      currentPackage: this.currentPackage,
      currentActivity: this.currentActivity,
      dimensions: { ...this.dimensions },
      allVisibleTexts: texts,
      elements: JSON.parse(JSON.stringify(app.elements)),
      hasVisionSupport: true,
      visionModelName: 'mock-claude-3-5-sonnet',
      screenshot: screenshotData,
      screenshotBase64: screenshotData?.base64,
    };
  }

  public async launchApp(
    packageName: string,
    activityName?: string,
    stopExisting?: boolean
  ): Promise<boolean> {
    this.actionLog.push({
      type: 'launch_app',
      params: { packageName, activityName, stopExisting },
      timestamp: Date.now(),
    });

    if (this.appRegistry.has(packageName)) {
      this.currentPackage = packageName;
      this.currentActivity = activityName || this.appRegistry.get(packageName)!.activityName;
      return true;
    }

    // Dynamic app creation
    this.appRegistry.set(packageName, {
      packageName,
      activityName: activityName || '.MainActivity',
      title: packageName,
      elements: [
        {
          id: 'app_title',
          text: `Welcome to ${packageName}`,
          bounds: { left: 100, top: 200, right: 900, bottom: 350, centerX: 500, centerY: 275 },
          clickable: false,
          visible: true,
        },
      ],
    });
    this.currentPackage = packageName;
    this.currentActivity = activityName || '.MainActivity';
    return true;
  }

  public async closeApp(packageName: string): Promise<boolean> {
    this.actionLog.push({
      type: 'close_app',
      params: { packageName },
      timestamp: Date.now(),
    });

    if (this.currentPackage === packageName) {
      this.currentPackage = 'com.google.android.apps.nexuslauncher';
      this.currentActivity = '.NexusLauncherActivity';
    }
    return true;
  }

  public async tap(x: number, y: number, durationMs?: number): Promise<boolean> {
    this.actionLog.push({ type: 'tap', params: { x, y, durationMs }, timestamp: Date.now() });

    const app = this.appRegistry.get(this.currentPackage);
    if (!app) return true;

    // Check hit elements
    const hitElement = app.elements.find((el) => {
      const b = el.bounds;
      return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    });

    if (hitElement) {
      if (hitElement.id === 'icon_youtube') {
        this.currentPackage = 'com.google.android.youtube';
        this.currentActivity = 'com.google.android.apps.youtube.app.WatchWhileActivity';
      } else if (hitElement.id === 'icon_settings') {
        this.currentPackage = 'com.android.settings';
        this.currentActivity = '.SettingsHomepageActivity';
      } else if (hitElement.id === 'icon_messages') {
        this.currentPackage = 'com.google.android.apps.messaging';
        this.currentActivity = '.ui.ConversationActivity';
      } else if (hitElement.id === 'send_btn' && this.textInputBuffer) {
        // Simulated message send: Move textInputBuffer into conversation transcript with Sent status!
        const sentText = this.textInputBuffer;
        this.textInputBuffer = '';
        app.elements.push({
          id: 'sent_bubble_' + Date.now(),
          text: sentText,
          bounds: { left: 300, top: 1800, right: 1020, bottom: 1950, centerX: 660, centerY: 1875 },
          clickable: false,
          visible: true,
        });
        app.elements.push({
          id: 'status_label_' + Date.now(),
          text: 'Sent',
          bounds: { left: 950, top: 1960, right: 1020, bottom: 2000, centerX: 985, centerY: 1980 },
          clickable: false,
          visible: true,
        });
      } else if (hitElement.id === 'yt_search_btn') {
        app.elements.push({
          id: 'search_results_container',
          text: 'Results for: ' + (this.textInputBuffer || 'trending'),
          bounds: { left: 40, top: 220, right: 1040, bottom: 1200, centerX: 540, centerY: 710 },
          clickable: true,
          visible: true,
        });
      }
    }

    return true;
  }

  public async swipe(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    durationMs?: number
  ): Promise<boolean> {
    this.actionLog.push({
      type: 'swipe',
      params: { startX, startY, endX, endY, durationMs },
      timestamp: Date.now(),
    });

    const app = this.appRegistry.get(this.currentPackage);
    if (app && startY > endY) {
      app.elements.push({
        id: 'scrolled_item_' + Date.now(),
        text: 'Recommended item scrolled into view',
        bounds: { left: 40, top: 1200, right: 1040, bottom: 1400, centerX: 540, centerY: 1300 },
        clickable: true,
        visible: true,
      });
    }
    return true;
  }

  public async typeText(
    text: string,
    clearExisting?: boolean,
    pressEnter?: boolean,
    maskSensitive?: boolean
  ): Promise<boolean> {
    this.actionLog.push({
      type: 'type_text',
      params: { text, clearExisting, pressEnter, maskSensitive },
      timestamp: Date.now(),
    });

    if (clearExisting) {
      this.textInputBuffer = text;
    } else {
      this.textInputBuffer += text;
    }

    const app = this.appRegistry.get(this.currentPackage);
    if (app) {
      app.elements.push({
        id: 'typed_label_' + Date.now(),
        text: maskSensitive ? '••••••••' : text,
        bounds: { left: 100, top: 200, right: 800, bottom: 280, centerX: 450, centerY: 240 },
        clickable: false,
        visible: true,
      });
    }

    return true;
  }

  public async pressNavButton(button: NavButton): Promise<boolean> {
    this.actionLog.push({ type: 'press_nav_button', params: { button }, timestamp: Date.now() });

    if (button === 'home') {
      this.currentPackage = 'com.google.android.apps.nexuslauncher';
      this.currentActivity = '.NexusLauncherActivity';
    } else if (button === 'back') {
      if (this.currentPackage !== 'com.google.android.apps.nexuslauncher') {
        this.currentPackage = 'com.google.android.apps.nexuslauncher';
        this.currentActivity = '.NexusLauncherActivity';
      }
    }
    return true;
  }

  public async wait(durationMs: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, Math.min(durationMs, 100)));
  }

  public async captureScreenshot(): Promise<{
    base64: string;
    format: 'png';
    width: number;
    height: number;
    timestamp: number;
  }> {
    return {
      base64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      format: 'png',
      width: this.dimensions.width,
      height: this.dimensions.height,
      timestamp: Date.now(),
    };
  }

  public getActionLog(): Array<{ type: string; params: unknown; timestamp: number }> {
    return [...this.actionLog];
  }

  public resetToHome(): void {
    this.currentPackage = 'com.google.android.apps.nexuslauncher';
    this.currentActivity = '.NexusLauncherActivity';
    this.textInputBuffer = '';
    this.actionLog = [];
  }
}

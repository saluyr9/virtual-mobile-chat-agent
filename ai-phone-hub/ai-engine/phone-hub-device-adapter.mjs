/**
 * Adapter from the AI Intelligence Engine's DeviceAdapterInterface to the
 * existing AI Phone Hub VirtualDeviceManager. All device access remains behind
 * the Hub's provider facade; this module never invokes arbitrary shell commands.
 */
export class PhoneHubDeviceAdapter {
  constructor(deviceManager, providerDeviceId) {
    if (!deviceManager || !providerDeviceId) throw new Error('Device manager and provider device ID are required');
    this.manager = deviceManager;
    this.deviceId = providerDeviceId;
  }
  async getDeviceId() { return this.deviceId; }
  async getDeviceInfo() {
    const info = await this.manager.info(this.deviceId);
    return { serial: this.deviceId, model: String(info?.model || 'Unknown Android device'), manufacturer: String(info?.manufacturer || 'Unknown'), androidVersion: String(info?.androidVersion || 'Unknown'), sdkInt: Number(info?.sdkInt || 0) };
  }
  async getDeviceStatus() {
    const state = await this.manager.observe(this.deviceId);
    return { isOnline: !!state.on, isScreenOn: !!state.on, batteryLevel: 0, connectionState: state.on ? 'connected' : 'offline' }; // Battery is not exposed by the current Hub provider; 0 is an unavailable sentinel, not a measured reading.
  }
  async getScreenDimensions() {
    const info = await this.manager.info(this.deviceId);
    const s = info?.screen || {};
    return { width: Number(s.w) > 0 ? Number(s.w) : 1080, height: Number(s.h) > 0 ? Number(s.h) : 2400 };
  }
  async captureScreenState(options = {}) {
    const [state, dimensions] = await Promise.all([this.manager.observe(this.deviceId), this.getScreenDimensions()]);
    let screen = { text: '', elements: [] };
    try { screen = await this.manager.readScreen(this.deviceId); } catch { /* provider does not expose UI hierarchy */ }
    let screenshot;
    if (options.captureScreenshot) {
      try {
        const shot = await this.manager.screenshot(this.deviceId);
        if (shot?.data) screenshot = { base64Data: shot.data, format: String(shot.mime || '').includes('jpeg') ? 'jpeg' : 'png', width: dimensions.width, height: dimensions.height, timestamp: Date.now() };
      } catch { /* screenshots may be unsupported by a provider */ }
    }
    const elements = Array.isArray(screen?.elements) ? screen.elements.map((e, i) => {
      const b = Array.isArray(e.bounds) ? e.bounds : [0, 0, 0, 0];
      const left = Number(b[0]) || 0, top = Number(b[1]) || 0, right = Number(b[2]) || 0, bottom = Number(b[3]) || 0;
      return { id: String(e.id || `element-${i}`), text: e.text || '', contentDescription: e.desc || '', bounds: { left, top, right, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 }, clickable: !!e.clickable, visible: true };
    }) : [];
    return { timestamp: Date.now(), currentPackage: String(state.foreground || 'unknown'), dimensions, allVisibleTexts: [String(screen?.text || '')].filter(Boolean), elements, screenshot, screenshotBase64: screenshot?.base64Data, hasVisionSupport: !!screenshot };
  }
  async launchApp(packageName) { await this.manager.execute(this.deviceId, { type: 'open_app', app: packageName }); return true; }
  async closeApp(packageName) { await this.manager.execute(this.deviceId, { type: 'close_app', app: packageName }); return true; }
  async tap(x, y, durationMs) { await this.manager.execute(this.deviceId, { type: 'tap', x: Math.round(x), y: Math.round(y) }); return true; }
  async swipe(startX, startY, endX, endY, durationMs = 300) { await this.manager.execute(this.deviceId, { type: 'swipe', x1: Math.round(startX), y1: Math.round(startY), x2: Math.round(endX), y2: Math.round(endY) }); return true; }
  async typeText(text, clearExisting = false, pressEnter = false, maskSensitive = false) { if (clearExisting) throw new Error('Clearing existing text is not supported by the current Phone Hub action contract'); if (pressEnter) throw new Error('Pressing Enter is not supported by the current Phone Hub action contract'); await this.manager.execute(this.deviceId, { type: 'type_text', text: String(text) }); return true; }
  async pressNavButton(button) {
    if (button === 'home') await this.manager.execute(this.deviceId, { type: 'press_home' });
    else if (button === 'back') await this.manager.execute(this.deviceId, { type: 'press_back' });
    else throw new Error(`Navigation button is not supported by the current Phone Hub provider: ${button}`);
    return true;
  }
  async wait(durationMs) { await new Promise(resolve => setTimeout(resolve, Math.max(0, Math.min(60000, durationMs)))); }
  async captureScreenshot() {
    const shot = await this.manager.screenshot(this.deviceId);
    if (!shot?.data) throw new Error(shot?.description || 'Screenshot data is not available from this provider');
    const dimensions = await this.getScreenDimensions();
    return { base64: shot.data, format: String(shot.mime || '').includes('jpeg') ? 'jpeg' : 'png', ...dimensions, timestamp: Date.now() };
  }
  async getCurrentForegroundApp() { const state = await this.manager.observe(this.deviceId); return { packageName: String(state.foreground || 'unknown') }; }
  async getInstalledPackages() { return this.manager.apps(this.deviceId); }
}

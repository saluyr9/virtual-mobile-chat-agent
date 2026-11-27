import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualDeviceManager, MockAndroidProvider } from '../provider.mjs';
import { PhoneHubDeviceAdapter } from './phone-hub-device-adapter.mjs';

test('Phone Hub adapter maps the engine contract onto the provider facade', async () => {
  const manager = new VirtualDeviceManager(new MockAndroidProvider());
  const id = await manager.create();
  await manager.start(id);
  const adapter = new PhoneHubDeviceAdapter(manager, id);
  assert.equal(await adapter.getDeviceId(), id);
  assert.equal((await adapter.getDeviceStatus()).connectionState, 'connected');
  assert.deepEqual(await adapter.getScreenDimensions(), { width: 1080, height: 2400 });
  await adapter.launchApp('Chrome');
  assert.equal((await adapter.getCurrentForegroundApp()).packageName, 'chrome');
  const screen = await adapter.captureScreenState();
  assert.match(screen.allVisibleTexts.join(' '), /Simulated screen/);
  assert.equal(screen.hasVisionSupport, false, 'simulator description is not a real screenshot');
  assert.ok((await adapter.getInstalledPackages()).includes('chrome'));
  await assert.rejects(adapter.pressNavButton('power'), /not supported/);
  await assert.rejects(adapter.typeText('hello', true, false), /Clearing existing text is not supported/);
  await assert.rejects(adapter.typeText('hello', false, true), /Pressing Enter is not supported/);
});

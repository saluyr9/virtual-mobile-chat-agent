// TEST FIXTURE ONLY (PROVIDER=emufake PROVIDER_MODULE=this file): the REAL EmulatorProvider driving the FAKE emulator toolchain, with a slow
// boot so a browser can observe starting/running. It is NOT Android and the label says so. Create the file named by EMU_FAKE_FAIL_FILE to make
// the next boots fail (to test the failed state in the UI).
import fs from 'node:fs';import {AndroidProviderFactory} from '../provider.mjs';import {EmulatorProvider} from '../emulator-provider.mjs';import {FakeEmulatorHost,fakeConfig} from './fake-emulator-host.mjs';
const host=new FakeEmulatorHost({bootMs:700});const failFile=process.env.EMU_FAKE_FAIL_FILE;
const p=new EmulatorProvider(fakeConfig(host,{cfg:{bootTimeoutMs:20000,stopTimeoutMs:5000}}));p.name='emufake';p.label='TEST FIXTURE — fake emulator toolchain (not Android)';
const start=p.startDevice.bind(p);p.startDevice=async id=>{host.failBoot=!!(failFile&&fs.existsSync(failFile));return start(id)};
AndroidProviderFactory.register('emufake',()=>p);

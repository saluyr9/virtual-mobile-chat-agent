// Checks whether THIS machine can run real Android virtual devices and prints the exact fix for anything missing.
// usage: npm run emulator:doctor [-- --json]     exit code 0 = ready, 1 = not ready
import {EmulatorProvider,emulatorConfigFromEnv} from '../emulator-provider.mjs';
const p=new EmulatorProvider(emulatorConfigFromEnv());const h=await p.checkHost();
if(process.argv.includes('--json')){console.log(JSON.stringify(h,null,2));process.exit(h.ok?0:1)}
console.log(`Android emulator host check  (${process.platform}/${process.arch})\n  SDK:   ${p.sdk||'(ANDROID_SDK_ROOT not set)'}\n  Image: ${p.image}\n  Home:  ${p.home}\n`);
for(const c of h.checks)console.log(`${c.ok?'  OK  ':' FAIL '} ${c.name}${c.detail?'  — '+c.detail:''}${c.ok?'':'\n        fix: '+c.fix}`);
console.log(h.ok?`\nREADY: this host can run up to ${h.capacity.maxRunning} concurrent virtual device(s) (${h.capacity.ramMbPerDevice} MB RAM each). Next: npm run test:real-emulator\n`:'\nNOT READY: real Android virtual devices cannot run on this host until every FAIL above is fixed (see EMULATOR_SETUP.md).\n');
process.exit(h.ok?0:1);

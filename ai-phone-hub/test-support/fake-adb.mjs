// TEST DOUBLE (not Android, not adb): a stateful fake of the adb commands AdbProvider uses. It records every argv it receives (`calls`)
// so tests can assert exactly what would have been sent to a device, including that user text is quoted for the remote shell.
import {DEFAULT_ALIASES} from '../adb-provider.mjs';
const PNG=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3,4]);
const freshDev=()=>({state:'device',awake:false,fg:'com.fake.launcher',sys:new Set(['com.android.chrome','com.android.settings','com.fake.launcher']),user:new Set(),booted:'1',bootanim:'stopped',avd:null,onKill:null,files:new Set(),ui:'<hierarchy><node text="Send" content-desc="" clickable="true" bounds="[100,200][300,260]"/><node text="Hello &amp; welcome" content-desc="" clickable="false" bounds="[0,0][500,100]"/></hierarchy>'});
export class FakeAdb{
 constructor(serials=['fake-1','fake-2','fake-3']){this.calls=[];this.devs=new Map(serials.map(s=>[s,freshDev()]));this.failNext=null;this.run=this.run.bind(this)}
 async run(args,o={}){this.calls.push(args.slice());if(this.failNext&&this.failNext.test(args.join(' '))){this.failNext=null;throw new Error('adb command failed: injected')}
  if(args[0]==='version')return'Android Debug Bridge version 1.0.41\n';
  if(args[0]==='connect'){const s=args[1];if(!/^[\w.-]+:\d+$/.test(s||''))throw new Error('adb command failed: cannot connect to '+s);if(!this.devs.has(s))this.devs.set(s,freshDev());else this.devs.get(s).state='device';return'connected to '+s+'\n'}
  if(args[0]==='disconnect'){this.devs.delete(args[1]);return''}
  if(args[0]==='devices')return'List of devices attached\n'+[...this.devs].map(([s,d])=>`${s}\t${d.state}`).join('\n')+'\n';
  if(args[0]!=='-s')throw new Error('adb: unsupported '+args[0]);const d=this.devs.get(args[1]);if(!d)throw new Error('adb command failed: device not found');const c=args.slice(2);
  if(c[0]==='wait-for-device')return'';
  if(c[0]==='emu'){if(c[1]==='avd'&&c[2]==='name')return(d.avd||'unknown')+'\nOK\n';if(c[1]==='kill'){d.onKill&&d.onKill();return'OK: killing emulator, bye bye\nOK\n'}throw new Error('fake adb: unsupported emu '+c[1])}
  if(c[0]==='install'){const base=c[2].split('/').pop().replace(/\.apk$/,'');const pkg=DEFAULT_ALIASES[base]||base;d.user.add(pkg);return'Performing Streamed Install\nSuccess\n'}
  if(c[0]==='exec-out'){if(c[1]==='screencap')return o.binary?PNG:PNG.toString('binary');if(c[1]==='uiautomator')return d.ui+'\nUI hierchary dumped to: /dev/tty\n'}
  if(c[0]!=='shell')throw new Error('adb: unsupported '+c[0]);const s=c.slice(1);
  if(s[0]==='getprop'){return({'sys.boot_completed':d.booted,'init.svc.bootanim':d.bootanim,'ro.build.version.sdk':'34','ro.product.cpu.abi':'x86_64','ro.product.model':'FakePhone','ro.product.manufacturer':'Fake Inc','ro.build.version.release':'14'}[s[1]]??'')+'\n'}
  if(s[0]==='input'&&s[1]==='keyevent'){if(s[2]==='224')d.awake=true;else if(s[2]==='223')d.awake=false;else if(s[2]==='3')d.fg='com.fake.launcher';return''}
  if(s[0]==='input')return'';
  if(s[0]==='dumpsys'&&s[1]==='power')return`  mWakefulness=${d.awake?'Awake':'Asleep'}\n`;
  if(s[0]==='dumpsys'&&s[1]==='window')return`  mCurrentFocus=Window{1a2b3c u0 ${d.fg}/${d.fg}.MainActivity}\n`;
  if(s[0]==='monkey'){const pkg=s[2];if(d.sys.has(pkg)||d.user.has(pkg)){if(!this.noFocus)d.fg=pkg;return'Events injected: 1\n'}return'** No activities found to run, monkey aborted.\n'}
  if(s[0]==='am'&&s[1]==='force-stop'){if(d.fg===s[2])d.fg='com.fake.launcher';return''}
  if(s[0]==='pm'&&s[1]==='list')return(s[3]==='-3'?[...d.user]:[...d.sys,...d.user]).map(p=>'package:'+p).join('\n')+'\n';
  if(s[0]==='pm'&&s[1]==='uninstall'){if(d.user.delete(s[2]))return'Success\n';return'Failure [DELETE_FAILED_INTERNAL_ERROR]\n'}
  if(s[0]==='pm'&&s[1]==='path'&&s[2]==='android')return'package:/system/framework/framework-res.apk\n';
  if(s[0]==='touch'){d.files.add(s[1]);return''}
  if(s[0]==='ls'){if(d.files.has(s[1]))return s[1]+'\n';throw new Error('adb command failed: ls: '+s[1]+': No such file or directory')}
  if(s[0]==='wm'&&s[1]==='size')return'Physical size: 1080x2400\n';
  throw new Error('fake adb: unsupported shell command '+s.join(' '))}
}

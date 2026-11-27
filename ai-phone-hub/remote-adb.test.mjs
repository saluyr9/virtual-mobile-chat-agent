// RemoteAdbProvider tests: the shared provider contract (against the fake adb, extended with
// connect/disconnect) plus remote-specific allocation behaviour. No real cloud endpoint is used.
import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {providerContract} from './provider.mjs';
import {RemoteAdbProvider} from './remote-adb-provider.mjs';
import {FakeAdb} from './test-support/fake-adb.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'remote-adb-apks-'));fs.writeFileSync(path.join(dir,'maps.apk'),'fake apk bytes');
const ENDPOINTS=['172.16.0.10:5555','172.16.0.11:5555'];
let fake=null; // each make() gets a fresh fake so contract tests cannot leak device state into each other
const make=()=>{fake=new FakeAdb([]);return new RemoteAdbProvider({run:fake.run,endpoints:ENDPOINTS,apkDir:dir})};
providerContract(make,{test,assert});
test('remote-adb: createDevice issues adb connect before allocating; deleteDevice disconnects',async()=>{const p=make();const{deviceId:id}=await p.createDevice({});assert.ok(ENDPOINTS.includes(id));assert.ok(fake.calls.some(c=>c[0]==='connect'&&c[1]===id),'expected an adb connect call for '+id);await p.deleteDevice(id);assert.ok(fake.calls.some(c=>c[0]==='disconnect'&&c[1]===id),'expected an adb disconnect call for '+id)});
test('remote-adb: an unreachable endpoint fails with a clear, endpoint-named error',async()=>{const base=new FakeAdb([]);const run=async(args,o)=>{if(args[0]==='connect')throw new Error('adb command failed: cannot connect');return base.run(args,o)};const p=new RemoteAdbProvider({run,endpoints:['down.example:5555']});await assert.rejects(p.createDevice({}),/no reachable remote adb endpoint.*down\.example:5555/)});
test('remote-adb: invalid endpoints are rejected at construction',()=>{assert.throws(()=>new RemoteAdbProvider({run:new FakeAdb([]).run,endpoints:['no-port-here']}),/Invalid remote adb endpoint/)});
test('remote-adb: healthCheck reports reachable endpoints and never throws',async()=>{const p=make();const h=await p.healthCheck();assert.equal(h.ok,true);assert.match(h.detail,/2\/2 remote endpoint/)});

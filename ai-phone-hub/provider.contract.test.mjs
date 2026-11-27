import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {MockAndroidProvider,providerContract} from './provider.mjs';import {SharedFileProvider} from './test-support/shared-provider.mjs';
await providerContract(()=>new MockAndroidProvider(),{test,assert});
for(const x of ['/tmp/sf-contract.db','/tmp/sf-contract.db-wal','/tmp/sf-contract.db-shm'])fs.rmSync(x,{force:true});
await providerContract(()=>new SharedFileProvider('/tmp/sf-contract.db',1),{test,assert}); // a third, file-backed provider must pass the same contract

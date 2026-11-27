import test from 'node:test';
import assert from 'node:assert/strict';
import { fastPlan, validateActions } from './core.mjs';
test('fast command supports clickable text targeting',()=>{
  assert.deepEqual(fastPlan('tap text Install'),[{type:'tap_text',text:'Install'}]);
  assert.deepEqual(validateActions([{type:'tap_text',text:'Continue'}]),[{type:'tap_text',text:'Continue'}]);
  assert.throws(()=>validateActions([{type:'tap_text',text:''}]),/text length/);
});

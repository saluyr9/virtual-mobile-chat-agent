import test from 'node:test';
import assert from 'node:assert/strict';
import { OllamaAIProvider } from './ai-ollama.mjs';

test('Ollama adapter sends local JSON-mode request and returns action plan', async () => {
  let request;
  const ai = new OllamaAIProvider({ model: 'qwen2.5:3b', fetchImpl: async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ message: { content: JSON.stringify({ actions: [{ type: 'open_app', app: 'Chrome' }], done: true, summary: 'Opened Chrome', expect: { foreground: 'Chrome' } }) } }) };
  }});
  const result = await ai.next({ instruction: 'Open Chrome', history: [{ actions: [] }], observation: { foreground: 'launcher' } });
  assert.equal(request.url, 'http://127.0.0.1:11434/api/chat');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'qwen2.5:3b'); assert.equal(body.stream, false); assert.equal(body.format, 'json');
  assert.equal(body.messages[1].role, 'user'); assert.match(body.messages[0].content, /Never request.*passwords/i);
  assert.deepEqual(result.actions, [{ type: 'open_app', app: 'Chrome' }]); assert.equal(result.done, true);
});

test('Ollama adapter rejects public endpoints and malformed plans', async () => {
  assert.throws(() => new OllamaAIProvider({ url: 'https://example.com/api/chat' }), /public endpoints are blocked/);
  const ai = new OllamaAIProvider({ fetchImpl: async () => ({ ok: true, json: async () => ({ message: { content: '{"actions":"open chrome","done":true}' } }) }) });
  await assert.rejects(ai.next({ instruction: 'open chrome' }), /response shape/);
});

test('Ollama adapter reports unavailable local model without leaking response data', async () => {
  const ai = new OllamaAIProvider({ fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'private server detail' }) });
  await assert.rejects(ai.next({ instruction: 'open chrome' }), e => e.message === 'Local AI error: HTTP 503');
});

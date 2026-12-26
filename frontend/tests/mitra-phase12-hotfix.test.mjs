import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudConsentForMessage, answerSource } from '../src/components/chat/mitraCloud.js';

test('cloud opt-in independent of local record and memory permissions', () => {
  for (const context of [false, true]) for (const memory of [false, true]) {
    assert.equal(cloudConsentForMessage({ member: true, consent: true, context, memory }), true);
  }
});
test('no cloud for guests, consent off, explicit record access or photo', () => {
  const base = { member: true, consent: true };
  for (const opt of [{ member: false }, { consent: false }, { once: true }, { photo: true }]) {
    assert.equal(cloudConsentForMessage({ ...base, ...opt }), false);
  }
});
test('only actual successful cloud answer gets Gemini label', () => {
  assert.equal(answerSource({ source: 'gemini', cloud_state: 'success' }), 'gemini');
  assert.equal(answerSource({ source: 'agronomy_knowledge_engine', cloud_state: 'provider_quota' }), 'local');
  assert.equal(answerSource({ source: 'gemini' }), null);
  assert.equal(answerSource({ source: 'assistant', cloud_state: 'ready' }), null);
});

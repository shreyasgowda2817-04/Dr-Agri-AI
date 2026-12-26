import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recentDialogueHistory, followUpHistory } from '../src/components/chat/mitraRecords.js';

const user = text => ({sender:'user', text});
const bot = (intent, text = 'private reply', extra = {}) => ({sender:'bot', intent, text, ...extra});

test('recent conversation keeps only user text in latest topic', () => {
  assert.deepEqual(recentDialogueHistory([
    user('Tomato fertilizer'), bot('agronomy', 'private crop details'),
    user('Flowering'), bot('agronomy', 'pretend crop recommendation'),
    user('How to irrigate?'), bot('agronomy'),
  ]), [{role:'user',content:'Tomato fertilizer'}, {role:'user',content:'Flowering'}, {role:'user',content:'How to irrigate?'}]);
});

test('topic changes and errors prevent stale crop context', () => {
  const old = [user('Tomato flowering'), bot('agronomy'), user('Open dashboard'), bot('navigation')];
  assert.deepEqual(recentDialogueHistory(old), []);
  assert.deepEqual(recentDialogueHistory([...old, user('Chilli'), bot('agronomy')]), [{role:'user',content:'Chilli'}]);
  assert.deepEqual(recentDialogueHistory([...old, user('Chilli'), bot('agronomy', 'failed', {error:true})]), []);
});

test('existing personal plan follow-up sends an explicit topic but not private records', () => {
  const msgs = [user('my crop plan'), bot('personal_plan', 'PRIVATE RECORD')];
  assert.deepEqual(recentDialogueHistory(msgs), []);
  assert.deepEqual(followUpHistory(msgs,'tomorrow',recentDialogueHistory(msgs)), [{role:'user',content:'my crop plan'}]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognizeCommand } from '../src/components/chat/voiceCommands.js';

test('English Kannada Hindi exact navigation', () => {
  for (const cmd of ['Open profile', 'ಪ್ರೊಫೈಲ್ ತೆರೆಯಿರಿ', 'प्रोफ़ाइल खोलो']) assert.equal(recognizeCommand(cmd), 'profile');
  for (const cmd of ['Open tasks', 'ಕ್ಯಾಲೆಂಡರ್ ತೆರೆಯಿರಿ', 'कैलेंडर खोलो']) assert.equal(recognizeCommand(cmd), 'calendar');
});
test('normalized exact navigation', () => {
  assert.equal(recognizeCommand('  OPEN   DASHBOARD! '), 'dashboard');
  assert.equal(recognizeCommand('Open notifications'), 'notifications');
});
test('unsafe or unrelated input does not navigate', () => {
  for (const cmd of ['Delete all data', 'Open profile then pay', 'https://evil.test', 'Give me fertilizer advice']) assert.equal(recognizeCommand(cmd), undefined);
});

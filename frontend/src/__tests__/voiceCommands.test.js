import { describe, it, expect } from 'vitest';
import { commands, recognizeCommand } from '../components/chat/voiceCommands';

describe('Chat voice commands', () => {
  it('recognizes each displayed localized phrase', () => {
    for (const [key, phrases] of Object.entries(commands)) {
      for (const phrase of phrases.split('|')) expect(recognizeCommand(phrase)).toBe(key);
    }
    expect(recognizeCommand('  Track   MY order. ')).toBe('orders');
  });
  it('keeps other speech as editable text', () => {
    for (const phrase of ['Do not open shop', 'cancel order', 'buy now', 'open https://example.org', 'show weather tomorrow', 'delete chat', '']) {
      expect(recognizeCommand(phrase)).toBeUndefined();
    }
  });
});

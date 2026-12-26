import { describe, it, vi, expect, afterEach } from 'vitest';
import {
  render,
  act,
  screen,
  fireEvent,
  cleanup,
} from '@testing-library/react';
import Mitra from '../components/chat/Mitra';
import { speakText } from '../utils/languageUtils';
vi.mock('../utils/languageUtils', () => ({
  speakText: vi.fn(),
  stopSpeaking: vi.fn(),
  toSpeechLocale: (x) => x,
}));
vi.mock('../services/api', () => ({ default: {} }));
let mic;
class Recognition {
  start() {
    mic = this;
  }
  abort() {
    if (mic === this) mic = null;
  }
}
function mount(language = 'en-IN') {
  vi.stubGlobal('SpeechRecognition', Recognition);
  const props = {
    language,
    onSend: vi.fn().mockResolvedValue({ text: 'Try **this**' }),
    onCommand: vi.fn(),
    onExit: vi.fn(),
  };
  const ui = render(<Mitra {...props} />);
  return { ...ui, ...props };
}
async function say(text, final = true) {
  await act(async () => {
    mic.onresult({
      results: [Object.assign([{ transcript: text }], { isFinal: final })],
    });
    mic.onend();
  });
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe('Hey Mitra', () => {
  it.each([
    ['en-IN', 'Hey Mitra, my leaves are yellow', 'Send'],
    ['kn-IN', 'ಹೇ ಮಿತ್ರ ನನ್ನ ಬೆಳೆ', 'ಕಳುಹಿಸಿ'],
    ['hi-IN', 'हे मित्र मेरी फसल', 'भेजो'],
  ])('requires confirmation in %s', async (language, phrase, confirm) => {
    const { onSend } = mount(language);
    await say(phrase);
    expect(onSend).not.toHaveBeenCalled();
    await say(confirm);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(speakText).toHaveBeenCalledWith(
      'Try this',
      language,
      expect.any(Object),
    );
    expect(mic).toBeNull();
    act(() => speakText.mock.calls[0][2].onEnd());
    expect(mic).toBeTruthy();
  });
  it.each([
    ['we heard hey mitra today', true],
    ['Hey Mitra track my order', false],
  ])('ignores non-wake and partial audio', async (text, final) => {
    const { onSend, onCommand } = mount();
    await say(text, final);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    expect(onCommand).not.toHaveBeenCalled();
  });
  it('supports wake alone, retry and confirmed commands', async () => {
    const { onCommand, onSend } = mount();
    await say('Hey Mithra!');
    await say('Open shop');
    await say('Cancel');
    await say('Track my order');
    expect(onCommand).not.toHaveBeenCalled();
    await say('Send');
    expect(onCommand).toHaveBeenCalledWith('orders');
    expect(onSend).not.toHaveBeenCalled();
  });
  it('turns off recognition while editing and blocks codes', async () => {
    const { onSend } = mount();
    await say('Hey Mitra, help me');
    const draft = screen.getByLabelText('Voice draft');
    fireEvent.focus(draft);
    expect(mic).toBeNull();
    fireEvent.change(draft, { target: { value: 'my OTP 123456' } });
    fireEvent.click(screen.getByText('Send'));
    expect(onSend).not.toHaveBeenCalled();
  });
  it('ends on page hide and ignores late answers', async () => {
    const { onExit, onSend, unmount } = mount();
    let finish;
    onSend.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await say('Hey Mitra check my tomato');
    await say('send');
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(onExit).toHaveBeenCalled();
    unmount();
    await act(async () => finish({ text: 'test' }));
    expect(speakText).not.toHaveBeenCalled();
  });

  it('shows clear localized microphone permission guidance when mic access is denied', async () => {
    mount('en-IN');
    await act(async () => {
      mic.onerror({ error: 'not-allowed' });
    });
    expect(screen.getByRole('alert').textContent).toContain('Microphone permission was denied');
  });
});

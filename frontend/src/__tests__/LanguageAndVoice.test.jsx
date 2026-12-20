import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import i18n from '../i18n';
import api from '../services/api';
import {
  normalizeLangCode,
  normalizeAppUiLang,
  toSpeechLocale,
  cleanTextForSpeech,
  setAppLanguage,
  speakText,
  stopSpeaking,
} from '../utils/languageUtils';
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import Scan from '../pages/Scan';
import ActionPanel from '../components/scan/ActionPanel';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const makeStore = (lang = 'en-IN') =>
  configureStore({
    reducer: { auth: authReducer, cart: cartReducer },
    preloadedState: {
      auth: {
        user: { id: 'f1', name: 'Kavitha', role: 'FARMER', preferred_language: lang },
        token: 'tok',
        isAuthenticated: true,
        isInitializing: false,
      },
    },
  });

const SpeechHookHarness = ({ language }) => {
  const { isListening, transcript, error, hasSupport, toggleListening } = useSpeechRecognition(language);
  return (
    <div>
      <span data-testid="speech-support">{String(hasSupport)}</span>
      <span data-testid="speech-listening">{String(isListening)}</span>
      <span data-testid="speech-transcript">{transcript}</span>
      <span data-testid="speech-error">{error || ''}</span>
      <button type="button" onClick={toggleListening}>
        ToggleMic
      </button>
    </div>
  );
};

describe('Multilingual Translations & Voice Assistance', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage('en');
    api.get.mockImplementation((url) => {
      if (url === '/farms') return Promise.resolve({ data: [] });
      if (url === '/ml/quota') return Promise.resolve({ data: { is_premium: false, scans_used: 0, limit: 5 } });
      if (url === '/reports/history') return Promise.resolve({ data: [] });
      if (url === '/ml/status') return Promise.resolve({ data: { status: 'available' } });
      return Promise.resolve({ data: [] });
    });
    api.put.mockResolvedValue({ data: { ok: true } });
  });

  afterEach(async () => {
    stopSpeaking();
    await i18n.changeLanguage('en');
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    delete window.SpeechSynthesisUtterance;
  });

  it('normalizes language codes, persists selection, and syncs profile', async () => {
    expect(normalizeLangCode('kn-IN')).toBe('kn');
    expect(normalizeLangCode('Kannada')).toBe('kn');
    expect(normalizeLangCode('hi-IN')).toBe('hi');
    expect(normalizeLangCode('Hindi')).toBe('hi');
    expect(normalizeLangCode('en-US')).toBe('en');
    expect(normalizeAppUiLang('te-IN')).toBe('en');
    expect(toSpeechLocale('kn')).toBe('kn-IN');
    expect(toSpeechLocale('hi-IN')).toBe('hi-IN');

    await setAppLanguage(i18n, 'kn-IN', { syncProfile: true, api });
    expect(i18n.language).toBe('kn');
    expect(document.documentElement.lang).toBe('kn');
    expect(window.localStorage.getItem('selectedLanguage')).toBe('kn');
    expect(api.put).toHaveBeenCalledWith('/auth/profile', { preferred_language: 'kn-IN' });
  });

  it('resolves all navigation, scan, and voice keys cleanly across en, kn, and hi', () => {
    const requiredKeys = [
      'ai_scan',
      'ai_assistant',
      'market_insights',
      'deliveries_portal',
      'inventory_portal',
      'b2b_portal',
      'advertiser_portal',
      'nav_tools_hub',
      'nav_market',
      'crop_health_title',
      'speak_symptoms',
      'stop_listening',
      'listen_to_report',
      'stop_reading',
      'tab_overview',
      'tab_symptoms',
      'tab_treatment',
      'tab_prevention',
      'tab_products',
      'tab_recovery',
      'Type or speak',
      'Ask Agri AI',
    ];

    for (const key of requiredKeys) {
      const enVal = i18n.getResource('en', 'translation', key);
      const knVal = i18n.getResource('kn', 'translation', key);
      const hiVal = i18n.getResource('hi', 'translation', key);

      expect(enVal).toBeTruthy();
      expect(knVal).toBeTruthy();
      expect(hiVal).toBeTruthy();
      expect(enVal).not.toBe(key);
    }

    // Verify authentic Kannada and Hindi scripts on critical labels
    expect(i18n.getResource('kn', 'translation', 'speak_symptoms')).toMatch(/[\u0C80-\u0CFF]/);
    expect(i18n.getResource('hi', 'translation', 'speak_symptoms')).toMatch(/[\u0900-\u097F]/);
    expect(i18n.getResource('kn', 'translation', 'listen_to_report')).toMatch(/[\u0C80-\u0CFF]/);
    expect(i18n.getResource('hi', 'translation', 'listen_to_report')).toMatch(/[\u0900-\u097F]/);
  });

  it('cleans markdown and selects Kannada voice after async voiceschanged during speakText', async () => {
    const cleaned = cleanTextForSpeech('🌱 **Tomato Blight** https://example.com #care');
    expect(cleaned).toBe('Tomato Blight care');

    let voicesList = [];
    const listeners = {};
    const speakMock = vi.fn();
    const cancelMock = vi.fn();

    class MockUtterance {
      constructor(text) {
        this.text = text;
      }
    }
    window.SpeechSynthesisUtterance = MockUtterance;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => voicesList,
        addEventListener: (ev, cb) => {
          listeners[ev] = cb;
        },
        removeEventListener: vi.fn(),
        speak: speakMock,
        cancel: cancelMock,
      },
    });

    const onStart = vi.fn();
    const speakPromise = speakText('**ಟೊಮೆಟೊ ಎಲೆ ಚುಕ್ಕೆ ರೋಗ**', 'kn-IN', { onStart });

    // Simulate Chrome firing voiceschanged asynchronously
    voicesList = [
      { lang: 'en-US', name: 'English US' },
      { lang: 'kn-IN', name: 'Google ಕನ್ನಡ' },
    ];
    listeners.voiceschanged?.();

    const started = await speakPromise;
    expect(started).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(speakMock).toHaveBeenCalledTimes(1);
    const spokenUtterance = speakMock.mock.calls[0][0];
    expect(spokenUtterance.lang).toBe('kn-IN');
    expect(spokenUtterance.voice?.name).toBe('Google ಕನ್ನಡ');
    expect(spokenUtterance.text).toBe('ಟೊಮೆಟೊ ಎಲೆ ಚುಕ್ಕೆ ರೋಗ');
  });

  it('recognizes speech in kn-IN and localizes microphone permission error', () => {
    let instance = null;
    class MockSpeechRecognition {
      constructor() {
        this.start = vi.fn(() => {
          this.onstart?.();
        });
        this.stop = vi.fn(() => {
          this.onend?.();
        });
        this.abort = vi.fn();
        instance = this;
      }
    }
    window.SpeechRecognition = MockSpeechRecognition;

    render(<SpeechHookHarness language="kn" />);
    expect(screen.getByTestId('speech-support').textContent).toBe('true');

    fireEvent.click(screen.getByText('ToggleMic'));
    expect(instance.lang).toBe('kn-IN');
    expect(screen.getByTestId('speech-listening').textContent).toBe('true');

    act(() => {
      instance.onresult?.({
        resultIndex: 0,
        results: [Object.assign([{ transcript: 'ಎಲೆಗಳ ಮೇಲೆ ಕಂದು ಚುಕ್ಕೆಗಳು' }], { isFinal: true })],
      });
    });
    expect(screen.getByTestId('speech-transcript').textContent).toBe('ಎಲೆಗಳ ಮೇಲೆ ಕಂದು ಚುಕ್ಕೆಗಳು');

    act(() => {
      instance.onerror?.({ error: 'not-allowed' });
    });
    expect(screen.getByTestId('speech-error').textContent).toMatch(/[\u0C80-\u0CFF]/);
  });

  it('renders Scan page and symptom voice button in Kannada when language is kn', async () => {
    class MockSpeechRecognition {
      constructor() {
        this.start = vi.fn();
        this.stop = vi.fn();
        this.abort = vi.fn();
      }
    }
    window.SpeechRecognition = MockSpeechRecognition;
    await i18n.changeLanguage('kn');

    render(
      <Provider store={makeStore('kn-IN')}>
        <MemoryRouter initialEntries={['/scan']}>
          <Scan />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /ಬೆಳೆ ಆರೋಗ್ಯ/i })).toBeTruthy();
    });
    expect(screen.getByRole('tab', { name: /ಹೊಸ ಸ್ಕ್ಯಾನ್/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /ಸ್ಕ್ಯಾನ್ ಇತಿಹಾಸ/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /ಧ್ವನಿಯಲ್ಲಿ ಹೇಳಿ/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /ನನ್ನ ಬೆಳೆಯನ್ನು ವಿಶ್ಲೇಷಿಸಿ/i })).toBeTruthy();
  });

  it('toggles ActionPanel Listen to Report and Stop Listening cleanly in Hindi', async () => {
    await i18n.changeLanguage('hi');
    const onListen = vi.fn();

    render(
      <ActionPanel
        result={{ id: 'r1', crop_name: 'Tomato', disease_name: 'Early Blight' }}
        onListen={onListen}
        onDownloadPDF={vi.fn()}
        onShare={vi.fn()}
        onSaveHistory={vi.fn()}
        onScanAnother={vi.fn()}
      />
    );

    const listenBtn = screen.getByRole('button', { name: /रिपोर्ट सुनें/i });
    fireEvent.click(listenBtn);
    expect(onListen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /सुनना बंद करें/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /सुनना बंद करें/i }));
    expect(screen.getByRole('button', { name: /रिपोर्ट सुनें/i })).toBeTruthy();
  });
});

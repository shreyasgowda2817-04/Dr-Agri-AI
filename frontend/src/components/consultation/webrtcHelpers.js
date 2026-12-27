/**
 * Pure WebRTC consultation helpers: ICE normalization, remote track merging,
 * diagnostics telemetry extraction, network adaptation, and EN/KN/HI copy.
 */

export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const DEFAULT_RTC_CONFIG = {
  iceServers: DEFAULT_ICE_SERVERS,
  iceCandidatePoolSize: 4,
};

export function shortLang(lang) {
  const code = String(lang || 'en').toLowerCase().split('-')[0].trim();
  if (code === 'kn' || code === 'hi') return code;
  return 'en';
}

const COPY = {
  en: {
    quality_unknown: 'Measuring connection', quality_good: 'Good connection', quality_fair: 'Fair connection', quality_poor: 'Weak connection',
    calling: 'Calling specialist...',
    ringing: 'Ringing... Waiting for participant to accept',
    connecting: 'Connecting direct audio and video...',
    connected: 'Connected',
    reconnecting: 'Reconnecting media and network...',
    disconnected: 'Participant disconnected',
    ended: 'Call ended',
    failed: 'Connection failed',
    text: 'Text consultation active',
    tapEnableAudio: 'Tap here to hear audio',
    audioBlockedHint: 'Browser paused incoming sound. Tap to turn on speaker audio.',
    weakNetworkAudioOnly: 'Weak internet detected. Video paused to keep voice clear.',
    resumeVideo: 'Try video again',
    turnNotConfigured: 'TURN relay not configured (same/open NAT only)',
    turnConfigured: 'TURN relay ready',
    turnActive: 'Relayed via TURN server',
    directP2p: 'Direct P2P / STUN',
    micDisconnected: 'Microphone disconnected. Reconnect your mic and tap Reconnect Mic.',
    reconnectMic: 'Reconnect Mic',
    cameraSwitchedBack: 'Switched to back camera',
    cameraSwitchedFront: 'Switched to front camera',
    cameraTurnedOn: 'Camera turned on',
    cameraTurnedOff: 'Camera turned off (audio active)',
    micMuted: 'Microphone muted',
    micUnmuted: 'Microphone unmuted',
    peerMicMuted: 'Participant muted mic',
    peerCameraOff: 'Camera is off',
    errPermission: 'Microphone or camera permission was blocked. Allow Microphone & Camera in your browser lock icon or site settings, then tap Retry.',
    errNotFound: 'No working microphone or camera found on this device. Connect a headset or check device audio settings.',
    errBusy: 'Microphone or camera is busy in another app. Close other calling apps and tap Retry.',
    errMediaUnsupported: 'Audio/video calling is unavailable in this browser or non-HTTPS page. You can continue using text chat.',
    errNegotiation: 'Could not establish a direct media link. Tap Retry Connection or switch to audio/text.',
    errIceFailed: 'Network blocked direct media connection between networks. Retry or check TURN/mobile network.',
    errSignalingTimeout: 'Connection took too long across networks. Tap Retry Connection or continue in text chat.',
  },
  kn: {
    quality_unknown: 'ಸಂಪರ್ಕ ಪರಿಶೀಲನೆ', quality_good: 'ಉತ್ತಮ ಸಂಪರ್ಕ', quality_fair: 'ಸಾಧಾರಣ ಸಂಪರ್ಕ', quality_poor: 'ದುರ್ಬಲ ಸಂಪರ್ಕ',
    calling: 'ತಜ್ಞರಿಗೆ ಕರೆ ಮಾಡಲಾಗುತ್ತಿದೆ...',
    ringing: 'ರಿಂಗ್ ಆಗುತ್ತಿದೆ... ಸ್ವೀಕರಿಸಲು ಕಾಯಲಾಗುತ್ತಿದೆ',
    connecting: 'ನೇರ ಆಡಿಯೋ ಮತ್ತು ವೀಡಿಯೊ ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ...',
    connected: 'ಸಂಪರ್ಕಗೊಂಡಿದೆ',
    reconnecting: 'ನೆಟ್‌ವರ್ಕ್ ಮರುಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ...',
    disconnected: 'ಸಹಭಾಗಿ ಸಂಪರ್ಕ ಕಡಿದಿದೆ',
    ended: 'ಕರೆ ಮುಕ್ತಾಯವಾಗಿದೆ',
    failed: 'ಸಂಪರ್ಕ ವಿಫಲವಾಗಿದೆ',
    text: 'ಪಠ್ಯ ಸಮಾಲೋಚನೆ ಸಕ್ರಿಯವಾಗಿದೆ',
    tapEnableAudio: 'ಧ್ವನಿ ಕೇಳಲು ಇಲ್ಲಿ ಟ್ಯಾಪ್ ಮಾಡಿ',
    audioBlockedHint: 'ಬ್ರೌಸರ್ ಧ್ವನಿಯನ್ನು ತಡೆದಿದೆ. ಕೇಳಲು ಟ್ಯಾಪ್ ಮಾಡಿ.',
    weakNetworkAudioOnly: 'ದುರ್ಬಲ ಇಂಟರ್ನೆಟ್: ಧ್ವನಿ ಸ್ಪಷ್ಟವಾಗಿರಲು ವೀಡಿಯೊ ನಿಲ್ಲಿಸಲಾಗಿದೆ.',
    resumeVideo: 'ವೀಡಿಯೊ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    turnNotConfigured: 'TURN ರಿಲೇ ಕಾನ್ಫಿಗರ್ ಆಗಿಲ್ಲ',
    turnConfigured: 'TURN ರಿಲೇ ಸಿದ್ಧವಾಗಿದೆ',
    turnActive: 'TURN ಸರ್ವರ್ ಮೂಲಕ ಸಂಪರ್ಕ',
    directP2p: 'ನೇರ P2P / STUN',
    micDisconnected: 'ಮೈಕ್ರೋಫೋನ್ ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ. ಮರುಸಂಪರ್ಕಿಸಿ.',
    reconnectMic: 'ಮೈಕ್ ಮರುಸಂಪರ್ಕಿಸಿ',
    cameraSwitchedBack: 'ಹಿಂಭಾಗದ ಕ್ಯಾಮೆರಾ ಆನ್ ಆಗಿದೆ',
    cameraSwitchedFront: 'ಮುಂಭಾಗದ ಕ್ಯಾಮೆರಾ ಆನ್ ಆಗಿದೆ',
    cameraTurnedOn: 'ಕ್ಯಾಮೆರಾ ಆನ್ ಆಗಿದೆ',
    cameraTurnedOff: 'ಕ್ಯಾಮೆರಾ ಆಫ್ (ಧ್ವನಿ ಚಾಲನೆಯಲ್ಲಿದೆ)',
    micMuted: 'ಮೈಕ್ರೋಫೋನ್ ಮ್ಯೂಟ್ ಆಗಿದೆ',
    micUnmuted: 'ಮೈಕ್ರೋಫೋನ್ ಅನ್‌ಮ್ಯೂಟ್ ಆಗಿದೆ',
    peerMicMuted: 'ಸಹಭಾಗಿ ಮೈಕ್ ಮ್ಯೂಟ್ ಮಾಡಿದ್ದಾರೆ',
    peerCameraOff: 'ಕ್ಯಾಮೆರಾ ಆಫ್ ಇದೆ',
    errPermission: 'ಮೈಕ್ರೋಫೋನ್ ಅಥವಾ ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    errNotFound: 'ಈ ಸಾಧನದಲ್ಲಿ ಮೈಕ್ರೋಫೋನ್ ಅಥವಾ ಕ್ಯಾಮೆರಾ ಕಂಡುಬಂದಿಲ್ಲ.',
    errBusy: 'ಮೈಕ್ರೋಫೋನ್ ಅಥವಾ ಕ್ಯಾಮೆರಾ ಮತ್ತೊಂದು ಆ್ಯಪ್‌ನಲ್ಲಿ ಬಳಕೆಯಲ್ಲಿದೆ. ಅದನ್ನು ಮುಚ್ಚಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    errMediaUnsupported: 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಆಡಿಯೋ/ವೀಡಿಯೊ ಲಭ್ಯವಿಲ್ಲ. ಪಠ್ಯ ಚಾಟ್ ಬಳಸಿ.',
    errNegotiation: 'ಮಾಧ್ಯಮ ಸಂಪರ್ಕ ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮರುಸಂಪರ್ಕಿಸಿ ಅಥವಾ ಪಠ್ಯ ಚಾಟ್ ಬಳಸಿ.',
    errIceFailed: 'ನೆಟ್‌ವರ್ಕ್‌ಗಳ ನಡುವೆ ನೇರ ಸಂಪರ್ಕ ತಡೆಯಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    errSignalingTimeout: 'ಸಂಪರ್ಕಕ್ಕೆ ಹೆಚ್ಚು ಸಮಯ ತೆಗೆದುಕೊಂಡಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  hi: {
    quality_unknown: 'कनेक्शन की जाँच', quality_good: 'अच्छा कनेक्शन', quality_fair: 'सामान्य कनेक्शन', quality_poor: 'कमज़ोर कनेक्शन',
    calling: 'विशेषज्ञ को कॉल किया जा रहा है...',
    ringing: 'रिंग हो रही है... स्वीकार होने की प्रतीक्षा',
    connecting: 'सीधा ऑडियो और वीडियो जोड़ा जा रहा है...',
    connected: 'कनेक्ट हो गया',
    reconnecting: 'नेटवर्क फिर से जोड़ा जा रहा है...',
    disconnected: 'प्रतिभागी डिस्कनेक्ट हो गया',
    ended: 'कॉल समाप्त हुई',
    failed: 'कनेक्शन विफल रहा',
    text: 'टेक्स्ट परामर्श सक्रिय है',
    tapEnableAudio: 'आवाज़ सुनने के लिए यहाँ टैप करें',
    audioBlockedHint: 'ब्राउज़र ने आवाज़ रोकी है। स्पीकर चालू करने के लिए टैप करें।',
    weakNetworkAudioOnly: 'कमज़ोर इंटरनेट: आवाज़ साफ़ रखने के लिए वीडियो रोका गया है।',
    resumeVideo: 'वीडियो फिर से चालू करें',
    turnNotConfigured: 'TURN रिले कॉन्फ़िगर नहीं है',
    turnConfigured: 'TURN रिले तैयार है',
    turnActive: 'TURN सर्वर के ज़रिए कनेक्टेड',
    directP2p: 'डायरेक्ट P2P / STUN',
    micDisconnected: 'माइक्रोफ़ोन डिस्कनेक्ट हो गया है। फिर से जोड़ें।',
    reconnectMic: 'माइक फिर से जोड़ें',
    cameraSwitchedBack: 'पीछे का कैमरा चालू है',
    cameraSwitchedFront: 'सामने का कैमरा चालू है',
    cameraTurnedOn: 'कैमरा चालू हो गया',
    cameraTurnedOff: 'कैमरा बंद (ऑडियो चालू है)',
    micMuted: 'माइक्रोफ़ोन म्यूट किया गया',
    micUnmuted: 'माइक्रोफ़ोन अनम्यूट किया गया',
    peerMicMuted: 'दूसरी तरफ़ से माइक म्यूट है',
    peerCameraOff: 'कैमरा बंद है',
    errPermission: 'माइक्रोफ़ोन या कैमरा की अनुमति बंद है। ब्राउज़र की साइट सेटिंग में अनुमति देकर फिर प्रयास करें।',
    errNotFound: 'इस डिवाइस पर माइक्रोफ़ोन या कैमरा नहीं मिला। हेडसेट जाँचें।',
    errBusy: 'माइक्रोफ़ोन या कैमरा किसी अन्य ऐप में उपयोग हो रहा है। उसे बंद करके फिर प्रयास करें।',
    errMediaUnsupported: 'इस ब्राउज़र में ऑडियो/वीडियो उपलब्ध नहीं है। आप टेक्स्ट चैट जारी रख सकते हैं।',
    errNegotiation: 'मीडिया कनेक्शन स्थापित नहीं हो सका। फिर प्रयास करें या टेक्स्ट चैट चुनें।',
    errIceFailed: 'अलग-अलग नेटवर्क के बीच कनेक्शन ब्लॉक हुआ। फिर से प्रयास करें।',
    errSignalingTimeout: 'कनेक्ट होने में अधिक समय लगा। फिर से प्रयास करें।',
  },
};

export function callText(key, lang = 'en') {
  const bucket = COPY[shortLang(lang)] || COPY.en;
  return bucket[key] || COPY.en[key] || key;
}

export function normalizeIceConfig(payload) {
  const rawServers = Array.isArray(payload?.iceServers) ? payload.iceServers : [];
  const validServers = rawServers.filter((entry) => {
    if (!entry || !entry.urls) return false;
    if (Array.isArray(entry.urls)) return entry.urls.some((u) => typeof u === 'string' && u.trim());
    return typeof entry.urls === 'string' && entry.urls.trim().length > 0;
  });

  const iceServers = validServers.length > 0 ? validServers : DEFAULT_ICE_SERVERS;
  const hasTurnUrl = iceServers.some((srv) => {
    const urls = Array.isArray(srv.urls) ? srv.urls : [srv.urls];
    return urls.some((u) => /^turns?:/i.test(String(u || '').trim()));
  });

  const rtcConfig = {
    iceServers,
    iceCandidatePoolSize: 4,
    ...(payload?.iceTransportPolicy === 'relay' && hasTurnUrl ? { iceTransportPolicy: 'relay' } : {}),
  };

  return {
    rtcConfig,
    turnConfigured: Boolean(payload?.turnConfigured || hasTurnUrl),
    credentialMode: payload?.credentialMode || (hasTurnUrl ? 'turn' : 'stun_only'),
  };
}

export function serializeIceCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate.toJSON === 'function') {
    return candidate.toJSON();
  }
  if (!candidate.candidate) return null;
  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    usernameFragment: candidate.usernameFragment ?? null,
  };
}

export function mergeTrackIntoStream(existingStream, incomingTrack) {
  const tracks = existingStream && typeof existingStream.getTracks === 'function'
    ? [...existingStream.getTracks()]
    : [];
  const filtered = tracks.filter(
    (t) => t.id !== incomingTrack.id && t.kind !== incomingTrack.kind
  );
  filtered.push(incomingTrack);
  if (typeof MediaStream === 'function') {
    return new MediaStream(filtered);
  }
  return {
    getTracks: () => filtered,
    getAudioTracks: () => filtered.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => filtered.filter((t) => t.kind === 'video'),
  };
}

export function extractAudioOnlyStream(stream) {
  if (!stream || typeof stream.getAudioTracks !== 'function') return null;
  const audioTracks = stream.getAudioTracks().filter((t) => t.readyState !== 'ended');
  if (!audioTracks.length) return null;
  if (typeof MediaStream === 'function') {
    return new MediaStream(audioTracks);
  }
  return {
    getTracks: () => audioTracks,
    getAudioTracks: () => audioTracks,
    getVideoTracks: () => [],
  };
}

export function computeElapsedSeconds(serverConnectedAtIso, localConnectedAtMs, nowMs = Date.now()) {
  let startMs = null;
  if (serverConnectedAtIso) {
    const parsed = Date.parse(serverConnectedAtIso);
    if (!Number.isNaN(parsed)) startMs = parsed;
  }
  if (startMs === null && typeof localConnectedAtMs === 'number' && !Number.isNaN(localConnectedAtMs)) {
    startMs = localConnectedAtMs;
  }
  if (startMs === null) return 0;
  return Math.max(0, Math.floor((nowMs - startMs) / 1000));
}

export function parseMediaError(err, lang = 'en') {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /permission|denied|not allowed/i.test(msg)) {
    return { code: 'permission_denied', fatal: false, message: callText('errPermission', lang) };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /not found|no device/i.test(msg)) {
    return { code: 'device_not_found', fatal: false, message: callText('errNotFound', lang) };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || /could not start|in use|busy/i.test(msg)) {
    return { code: 'device_busy', fatal: false, message: callText('errBusy', lang) };
  }
  if (!navigator?.mediaDevices?.getUserMedia || name === 'UnsupportedError') {
    return { code: 'media_unsupported', fatal: true, message: callText('errMediaUnsupported', lang) };
  }
  return { code: name || 'media_error', fatal: false, message: callText('errNotFound', lang) };
}

export async function extractPeerDiagnostics(pc, prevSnapshot = null) {
  if (!pc || typeof pc.getStats !== 'function') return null;
  try {
    const stats = await pc.getStats();
    let audioPacketsSent = 0;
    let audioPacketsReceived = 0;
    let audioPacketsLost = 0;
    let rttMs = null;
    let selectedPairId = null;
    let localCandidateId = null;
    let remoteCandidateId = null;
    const candidates = new Map();
    const pairs = [];

    stats.forEach((report) => {
      if (!report || !report.type) return;
      if (report.type === 'outbound-rtp' && (report.kind === 'audio' || report.mediaType === 'audio') && !report.isRemote) {
        audioPacketsSent += Number(report.packetsSent || 0);
      } else if (report.type === 'inbound-rtp' && (report.kind === 'audio' || report.mediaType === 'audio') && !report.isRemote) {
        audioPacketsReceived += Number(report.packetsReceived || 0);
        audioPacketsLost += Number(report.packetsLost || 0);
      } else if (report.type === 'transport' && report.selectedCandidatePairId) {
        selectedPairId = report.selectedCandidatePairId;
      } else if (report.type === 'candidate-pair') {
        pairs.push(report);
      } else if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
        candidates.set(report.id, report);
      }
    });

    const activePair =
      pairs.find((p) => p.id === selectedPairId) ||
      pairs.find((p) => p.nominated && p.state === 'succeeded') ||
      pairs.find((p) => p.state === 'succeeded');

    if (activePair) {
      localCandidateId = activePair.localCandidateId;
      remoteCandidateId = activePair.remoteCandidateId;
      if (typeof activePair.currentRoundTripTime === 'number' && !Number.isNaN(activePair.currentRoundTripTime)) {
        rttMs = Math.round(activePair.currentRoundTripTime * 1000);
      }
    }

    const localType = candidates.get(localCandidateId)?.candidateType || null;
    const remoteType = candidates.get(remoteCandidateId)?.candidateType || null;
    const usingTurnRelay = localType === 'relay' || remoteType === 'relay';

    const deltaRecv = prevSnapshot ? Math.max(0, audioPacketsReceived - (prevSnapshot.audioPacketsReceived || 0)) : audioPacketsReceived;
    const deltaLost = prevSnapshot ? Math.max(0, audioPacketsLost - (prevSnapshot.audioPacketsLost || 0)) : audioPacketsLost;
    const totalWindow = deltaRecv + deltaLost;
    const packetLossPct = totalWindow > 0 ? Number(((deltaLost / totalWindow) * 100).toFixed(1)) : 0;

    let networkQuality = rttMs === null && !totalWindow ? 'unknown' : 'good';
    if ((rttMs !== null && rttMs >= 600) || packetLossPct >= 8) {
      networkQuality = 'poor';
    } else if ((rttMs !== null && rttMs >= 300) || packetLossPct >= 3) {
      networkQuality = 'fair';
    }

    return {
      audioPacketsSent,
      audioPacketsReceived,
      audioPacketsLost,
      rttMs,
      packetLossPct,
      localCandidateType: localType,
      remoteCandidateType: remoteType,
      usingTurnRelay,
      networkQuality,
    };
  } catch {
    return null;
  }
}

export async function adaptVideoSenderBitrate(pc, networkQuality) {
  if (networkQuality === 'unknown') return;
  if (!pc || typeof pc.getSenders !== 'function') return;
  const sender = pc.getSenders().find((s) => s?.track?.kind === 'video');
  if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') return;
  const targetMax = networkQuality === 'poor' ? 120000 : networkQuality === 'fair' ? 280000 : 600000;
  try {
    const params = sender.getParameters() || {};
    const encodings = Array.isArray(params.encodings) && params.encodings.length ? params.encodings : [{}];
    if (encodings[0].maxBitrate === targetMax) return;
    encodings[0] = { ...encodings[0], maxBitrate: targetMax };
    params.encodings = encodings;
    await sender.setParameters(params);
  } catch {
    // Some browsers disallow dynamic encoding updates; ignore cleanly.
  }
}

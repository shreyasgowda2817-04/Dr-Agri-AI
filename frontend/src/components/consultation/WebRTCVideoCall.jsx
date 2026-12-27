import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Monitor,
  MessageSquare,
  Send,
  X,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Activity,
  Volume2,
  Wifi,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { resolveWsUrl } from '../../utils/apiConfig';
import { readAuthStorage } from '../../utils/authStorage';
import api from '../../services/api';
import {
  DEFAULT_RTC_CONFIG,
  adaptVideoSenderBitrate,
  callText,
  computeElapsedSeconds,
  extractAudioOnlyStream,
  extractPeerDiagnostics,
  mergeTrackIntoStream,
  normalizeIceConfig,
  parseMediaError,
  serializeIceCandidate,
} from './webrtcHelpers';

export const WebRTCVideoCall = ({
  roomName,
  callId,
  callType = 'video',
  currentUser = {},
  peerName = '',
  onEndCall,
  isExpert = false,
  initialConnectedAt = null,
}) => {
  const { i18n } = useTranslation();
  const uiLang = i18n?.language || currentUser?.preferred_language || 'en';
  const txt = useCallback((key) => callText(key, uiLang), [uiLang]);

  // Media state
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(callType !== 'video');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const cameraBusy = useRef(false);
  const [changingCamera, setChangingCamera] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [callDuration, setCallDuration] = useState(0);
  const [connectionAttempt, setConnectionAttempt] = useState(0);

  // Remote state & playback guards
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteAudio, setHasRemoteAudio] = useState(false);
  const [remoteMediaState, setRemoteMediaState] = useState({
    audioMuted: false,
    videoMuted: callType !== 'video',
    videoUnavailable: false,
  });
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [micDisconnected, setMicDisconnected] = useState(false);
  const [weakNetworkPausedVideo, setWeakNetworkPausedVideo] = useState(false);

  // Explicit WebRTC Call Lifecycle:
  // 'calling' | 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'ended' | 'failed' | 'text'
  const [callState, setCallState] = useState(callType === 'text' ? 'text' : 'calling');
  const [signalingState, setSignalingState] = useState('stable');
  const [peerConnectionState, setPeerConnectionState] = useState('new');
  const [iceConnectionState, setIceConnectionState] = useState('new');
  const [isSignalingOpen, setIsSignalingOpen] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [permissionError, setPermissionError] = useState(null);
  const [lastConnectionError, setLastConnectionError] = useState('');
  const [iceInfo, setIceInfo] = useState({ turnConfigured: false, credentialMode: 'stun_only' });
  const [diagnostics, setDiagnostics] = useState({
    audioPacketsSent: 0,
    audioPacketsReceived: 0,
    rttMs: null,
    packetLossPct: 0,
    localCandidateType: null,
    remoteCandidateType: null,
    usingTurnRelay: false,
    networkQuality: 'unknown',
    micActivity: 0,
  });

  // Compatibility with existing status checks and tests
  const connectionStatus =
    callState === 'connected'
      ? 'connected'
      : callState === 'connecting'
      ? 'connecting'
      : callState === 'reconnecting' || callState === 'disconnected'
      ? 'disconnected'
      : 'waiting';

  // In-call chat
  const [isChatOpen, setIsChatOpen] = useState(callType === 'text');
  const [chatReady, setChatReady] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Refs for cleanup, timers, and concurrent signaling serialization
  const containerRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const peerConnection = useRef(null);
  const ws = useRef(null);
  const authenticatedRef = useRef(false);
  const streamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const screenTrackRef = useRef(null);
  const originalVideoTrackRef = useRef(null);
  const audioContextRef = useRef(null);
  const micMeterTimerRef = useRef(null);
  const onEndRef = useRef(onEndCall);
  onEndRef.current = onEndCall;
  const terminalRef = useRef(false);
  const serverConnectedAtRef = useRef(initialConnectedAt || null);
  const localConnectedAtRef = useRef(null);
  const isAudioMutedRef = useRef(isAudioMuted);
  isAudioMutedRef.current = isAudioMuted;
  const isVideoMutedRef = useRef(isVideoMuted);
  isVideoMutedRef.current = isVideoMuted;
  const callStateRef = useRef(callState);
  callStateRef.current = callState;
  const facingModeRef = useRef(facingMode);
  facingModeRef.current = facingMode;
  const poorNetworkStreakRef = useRef(0);
  const autoPausedVideoRef = useRef(false);
  const lastDiagSnapshotRef = useRef(null);
  const setupRunRef = useRef(0);

  const displayName =
    currentUser?.displayName ||
    (isExpert
      ? currentUser?.name?.startsWith('Dr.')
        ? currentUser.name
        : `Dr. ${currentUser?.name || 'Agronomist'}`
      : currentUser?.name || 'Farmer');
  const remoteDisplayName = peerName || (isExpert ? 'Farmer' : 'Dr. Agri AI Specialist');

  const formatDuration = (totalSeconds) => {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  };

  const stopAudioMeter = useCallback(() => {
    clearInterval(micMeterTimerRef.current);
    micMeterTimerRef.current = null;
    if (audioContextRef.current) {
      audioContextRef.current.close?.().catch(() => {});
      audioContextRef.current = null;
    }
    setDiagnostics((d) => ({ ...d, micActivity: 0 }));
  }, []);

  const startMicActivityMeter = useCallback((stream) => {
    stopAudioMeter();
    if (!stream || typeof stream.getAudioTracks !== 'function' || !stream.getAudioTracks().length) return;
    const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      micMeterTimerRef.current = setInterval(() => {
        const audioTrack = streamRef.current?.getAudioTracks?.()[0];
        if (!audioTrack || !audioTrack.enabled || audioTrack.readyState === 'ended') {
          setDiagnostics((d) => ({ ...d, micActivity: 0 }));
          return;
        }
        analyser.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i += 1) sum += bins[i];
        const avg = Math.min(100, Math.round((sum / bins.length / 128) * 100));
        setDiagnostics((d) => ({ ...d, micActivity: avg }));
      }, 400);
    } catch {
      // Ignore AudioContext blocks in restricted browsers
    }
  }, [stopAudioMeter]);

  const sendMediaState = useCallback((audioMuted, videoMuted, videoUnavailable = false) => {
    if (!authenticatedRef.current || ws.current?.readyState !== WebSocket.OPEN) return;
    try {
      ws.current.send(
        JSON.stringify({
          type: 'media_state',
          audioMuted: Boolean(audioMuted),
          videoMuted: Boolean(videoMuted),
          videoUnavailable: Boolean(videoUnavailable),
        })
      );
    } catch {
      // Ignore closed-socket races
    }
  }, []);

  const releaseAllMedia = useCallback(() => {
    stopAudioMeter();
    if (screenTrackRef.current) {
      screenTrackRef.current.stop?.();
      screenTrackRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks?.().forEach((track) => track.stop?.());
      streamRef.current = null;
    }
    if (originalVideoTrackRef.current) {
      originalVideoTrackRef.current.stop?.();
      originalVideoTrackRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks?.().forEach((track) => track.stop?.());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    setLocalStream(null);
    setRemoteStream(null);
  }, [stopAudioMeter]);

  // 1. Initialize Local Media Stream (camera failure degrades gracefully to audio-only without killing audio)
  const initLocalMedia = useCallback(
    async (isAudioOnly = false, facing = 'user', runId = undefined) => {
      setPermissionError(null);
      setMicDisconnected(false);
      setStatusMessage(txt('connecting'));

      if (!navigator?.mediaDevices?.getUserMedia) {
        const info = parseMediaError({ name: 'UnsupportedError' }, uiLang);
        setPermissionError(info.message);
        setLastConnectionError(info.code);
        setIsChatOpen(true);
        return null;
      }

      const audioConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      const videoConstraints = isAudioOnly
        ? false
        : {
            facingMode: { ideal: facing },
            width: { ideal: 640, max: 1280 },
            height: { ideal: 480, max: 720 },
            frameRate: { ideal: 20, max: 24 },
          };

      const attachTrackLifecycle = (stream) => {
        if (terminalRef.current || (runId !== undefined && setupRunRef.current !== runId)) {
          stream.getTracks?.().forEach((tr) => tr.stop?.());
          return null;
        }
        const audioTrack = stream.getAudioTracks?.()[0];
        if (audioTrack) {
          audioTrack.enabled = !isAudioMutedRef.current;
          audioTrack.onended = () => {
            setMicDisconnected(true);
            setLastConnectionError('mic_disconnected');
          };
        }
        const videoTrack = stream.getVideoTracks?.()[0];
        if (videoTrack) {
          videoTrack.enabled = !isVideoMutedRef.current;
          originalVideoTrackRef.current = videoTrack;
        }
        streamRef.current = stream;
        setLocalStream(stream);
        startMicActivityMeter(stream);

        if (localVideoRef.current && videoTrack) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.defaultMuted = true;
          localVideoRef.current.muted = true;
          try {
            Promise.resolve(localVideoRef.current.play?.()).catch(() => {});
          } catch {
            // Ignore autoplay / DOM play errors on local muted preview
          }
        }
        return stream;
      };

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: videoConstraints,
        });
        return attachTrackLifecycle(stream);
      } catch (err) {
        if (terminalRef.current || (runId !== undefined && setupRunRef.current !== runId)) {
          return null;
        }
        if (!isAudioOnly) {
          // Camera failed or blocked — fall back strictly to audio-only while keeping audio active
          try {
            const audioStream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            const attached = attachTrackLifecycle(audioStream);
            if (!attached) return null;
            setIsVideoMuted(true);
            isVideoMutedRef.current = true;
            const info = parseMediaError(err, uiLang);
            setLastConnectionError(`video_fallback:${info.code}`);
            return attached;
          } catch (audioErr) {
            if (runId !== undefined && setupRunRef.current !== runId) return null;
            const parsed = parseMediaError(audioErr, uiLang);
            setPermissionError(parsed.message);
            setLastConnectionError(parsed.code);
            setIsVideoMuted(true);
            setIsChatOpen(true);
            return null;
          }
        }
        const parsed = parseMediaError(err, uiLang);
        setPermissionError(parsed.message);
        setLastConnectionError(parsed.code);
        setIsChatOpen(true);
        return null;
      }
    },
    [startMicActivityMeter, txt, uiLang]
  );

  // 2. Main WebSocket Signaling & Perfect-Negotiation RTCPeerConnection Lifecycle
  useEffect(() => {
    const runId = ++setupRunRef.current;
    let mounted = true;
    let socket = null;
    let pc = null;
    let pingTimer = null;
    let authDeadline = null;
    let awaitingPong = false;
    let resumeSocket = null;
    let retryTimer = null;
    let offerTimer = null;
    let fallbackOfferTimer = null;
    let mediaTimeoutTimer = null;
    let iceRestartTimer = null;

    let retries = 0;
    let remotePresent = false;
    let accepted = false;
    let makingOffer = false;
    let ignoreOffer = false;
    let mediaConnected = false;
    let attemptedIceRestart = false;
    let relayAvailable = false;
    let mediaFallback = callType === 'text';
    let lastSentToken = '';
    const candidateBuffer = [];
    let signalChain = Promise.resolve();

    const polite = Boolean(isExpert);
    terminalRef.current = false;
    authenticatedRef.current = false;
    localConnectedAtRef.current = null;
    setIsSignalingOpen(false);
    setHasRemoteAudio(false);
    setHasRemoteVideo(false);
    setAudioPlaybackBlocked(false);
    setCallState(mediaFallback ? 'text' : 'calling');
    setStatusMessage(txt(mediaFallback ? 'text' : 'calling'));

    const enqueueSignal = (task) => {
      signalChain = signalChain.then(task).catch((err) => {
        if (mounted) {
          setLastConnectionError(err?.name || err?.message || 'signal_error');
        }
      });
      return signalChain;
    };

    const sendSignal = (payload) => {
      if (!authenticatedRef.current || socket?.readyState !== WebSocket.OPEN) return false;
      try {
        socket.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    };

    const flushCandidates = async () => {
      if (!pc || !pc.remoteDescription) return;
      while (candidateBuffer.length > 0) {
        const cand = candidateBuffer.shift();
        await pc.addIceCandidate(cand).catch(() => {});
      }
    };

    const markConnected = (serverTs = null) => {
      if (!mounted || mediaFallback || terminalRef.current) return;
      if (serverTs) serverConnectedAtRef.current = serverTs;
      if (!localConnectedAtRef.current) localConnectedAtRef.current = Date.now();
      clearTimeout(mediaTimeoutTimer);
      clearTimeout(iceRestartTimer);
      if (!mediaConnected) {
        mediaConnected = true;
        sendSignal({ type: 'media_ready' });
        sendSignal({
          type: 'media_state',
          audioMuted: isAudioMutedRef.current,
          videoMuted: isVideoMutedRef.current,
          videoUnavailable: !streamRef.current?.getVideoTracks?.()?.length,
        });
      }
      setCallState('connected');
      setStatusMessage(txt('connected'));
    };

    const enterTextFallback = (message, reasonCode = 'media_failed') => {
      if (!mounted || terminalRef.current) return;
      mediaFallback = true;
      setLastConnectionError(reasonCode);
      setIsChatOpen(true);
      setCallState(accepted && remotePresent ? 'text' : 'failed');
      setStatusMessage(message);
    };

    const finishTerminal = (status) => {
      if (!mounted || terminalRef.current) return;
      terminalRef.current = true;
      clearInterval(pingTimer);
      clearTimeout(retryTimer);
      clearTimeout(offerTimer);
      clearTimeout(fallbackOfferTimer);
      clearTimeout(mediaTimeoutTimer);
      clearTimeout(iceRestartTimer);
      releaseAllMedia();
      pc?.close?.();
      setCallState('ended');
      setStatusMessage(txt('ended'));
      onEndRef.current?.(status);
    };

    const sendOffer = async (iceRestart = false) => {
      if (
        !mounted ||
        !accepted ||
        !remotePresent ||
        mediaFallback ||
        !pc ||
        makingOffer ||
        !authenticatedRef.current
      ) {
        return;
      }
      if (pc.signalingState && pc.signalingState !== 'stable') return;
      makingOffer = true;
      try {
        if (!mediaConnected) {
          setCallState('connecting');
          setStatusMessage(txt('connecting'));
        }
        const needsRestart = Boolean(iceRestart || (pc.currentRemoteDescription && !mediaConnected));
        const created = await pc.createOffer({
          iceRestart: needsRestart,
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        if (!mounted || !pc) return;
        await pc.setLocalDescription(created);
        sendSignal({ type: 'offer', sdp: pc.localDescription });
      } catch (err) {
        setLastConnectionError(err?.name || 'offer_error');
        if (!mediaConnected) {
          enterTextFallback(txt('errNegotiation'), 'offer_error');
        }
      } finally {
        makingOffer = false;
      }
    };

    // Both browser state events can fire for one transport failure.
    const restartTransport = () => {
      if (!mounted || terminalRef.current || mediaFallback || attemptedIceRestart) return;
      attemptedIceRestart = true;
      if (relayAvailable && pc?.setConfiguration && pc.getConfiguration) {
        try {
          const config = pc.getConfiguration();
          pc.setConfiguration({ ...config, iceTransportPolicy: 'relay' });
        } catch {
          setLastConnectionError('relay_policy_unavailable');
        }
      }
      mediaConnected = false;
      setCallState('reconnecting');
      setStatusMessage(txt('reconnecting'));
      clearTimeout(iceRestartTimer);
      clearTimeout(mediaTimeoutTimer);
      mediaTimeoutTimer = setTimeout(() => {
        if (mounted && !mediaConnected) enterTextFallback(txt('errIceFailed'), 'ice_failed');
      }, 20000);
      if (!authenticatedRef.current || !remotePresent) return;
      if (isExpert) sendSignal({ type: 'ice_restart' });
      else enqueueSignal(async () => {
        if (pc?.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({type:'rollback'});
        }
        await sendOffer(true);
      });
    };

    const scheduleNegotiation = () => {
      if (!accepted || !remotePresent) return;
      setChatReady(true);
      if (mediaFallback) {
        setIsChatOpen(true);
        setCallState('text');
        setStatusMessage(txt('text'));
        return;
      }
      clearTimeout(mediaTimeoutTimer);
      mediaTimeoutTimer = setTimeout(() => {
        if (mounted && !mediaConnected && !terminalRef.current) {
          if (relayAvailable && !attemptedIceRestart) restartTransport();
          else enterTextFallback(txt('errSignalingTimeout'), 'media_timeout');
        }
      }, relayAvailable ? 12000 : 25000);

      if (!isExpert) {
        clearTimeout(offerTimer);
        offerTimer = setTimeout(() => enqueueSignal(async () => {
          // A reconnect can lose the answer. Re-send the pending offer with gathered candidates.
          if (!mounted || !remotePresent || mediaFallback || !pc) return;
          if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
            sendSignal({ type: 'offer', sdp: pc.localDescription });
          } else if (!mediaConnected) {
            await sendOffer(false);
          }
        }), 150);
      } else {
        // Backup offer from expert if farmer missed trigger or joined slowly
        clearTimeout(fallbackOfferTimer);
        fallbackOfferTimer = setTimeout(() => {
          if (mounted && !mediaConnected && pc && !pc.currentRemoteDescription && pc.signalingState === 'stable') {
            sendOffer(false);
          }
        }, 2500);
      }
    };

    const ensureTokenAndConnect = async (forceRefresh = false) => {
      if (!mounted || terminalRef.current) return;
      let token = readAuthStorage('token');
      if (forceRefresh || !token) {
        try {
          const refreshRes = await api.post('/auth/refresh');
          if (refreshRes?.data?.access_token) {
            token = refreshRes.data.access_token;
          } else {
            token = readAuthStorage('token');
          }
        } catch {
          token = readAuthStorage('token');
        }
      }
      if (!mounted || terminalRef.current) return;
      if (!token) {
        setCallState('failed');
        setLastConnectionError('missing_auth_token');
        setStatusMessage('Sign in again to resume consultation.');
        return;
      }

      try {
        socket = new WebSocket(resolveWsUrl(`/api/v1/consultations/ws/call/${encodeURIComponent(roomName)}`));
      } catch {
        enterTextFallback(txt('errIceFailed'), 'ws_init_failed');
        return;
      }
      ws.current = socket;
      awaitingPong = false;
      authDeadline = setTimeout(() => {
        if (mounted && !authenticatedRef.current) socket.close();
      }, 20000);

      socket.onopen = () => {
        const freshToken = readAuthStorage('token') || token;
        lastSentToken = freshToken;
        socket.send(JSON.stringify({ type: 'authenticate', token: freshToken }));
      };

      socket.onmessage = (event) => {
        if (!mounted || terminalRef.current) return;
        if (event.data === 'pong') { awaitingPong = false; return; }
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        if (data.type === 'authenticated') {
          clearTimeout(authDeadline);
          authenticatedRef.current = true;
          setIsSignalingOpen(true);
          retries = 0;
          if (data.connected_at) serverConnectedAtRef.current = data.connected_at;
          accepted = ['accepted', 'in_progress'].includes(data.status);
          remotePresent = Boolean(data.peer_present || data.peer_count >= 2);
          if (!mediaConnected) {
            setCallState(mediaFallback ? 'text' : accepted ? (remotePresent ? 'connecting' : 'ringing') : 'calling');
            setStatusMessage(txt(mediaFallback ? 'text' : accepted ? (remotePresent ? 'connecting' : 'ringing') : 'calling'));
          }
          sendSignal({ type: 'peer_ready' });
          if (mediaConnected) sendSignal({ type: 'media_ready' });
          if (streamRef.current) {
            sendMediaState(
              isAudioMutedRef.current,
              isVideoMutedRef.current,
              !streamRef.current.getVideoTracks?.().length
            );
          }
          clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (socket.readyState !== WebSocket.OPEN) return;
            const latestToken = readAuthStorage('token');
            if (latestToken && latestToken !== lastSentToken) {
              lastSentToken = latestToken;
              socket.send(JSON.stringify({ type: 'refresh_auth', token: latestToken }));
            }
            if (awaitingPong) { socket.close(); return; }
            awaitingPong = true;
            socket.send('ping');
          }, 15000);
          scheduleNegotiation();
          return;
        }

        if (!authenticatedRef.current) return;

        if (data.type === 'auth_refreshed') {
          return;
        }

        if (data.type === 'call_accepted') {
          accepted = true;
          if (!mediaConnected) {
            setCallState(remotePresent ? 'connecting' : 'ringing');
            setStatusMessage(txt(remotePresent ? 'connecting' : 'ringing'));
          }
          sendSignal({ type: 'peer_ready' });
          scheduleNegotiation();
          return;
        }

        if (data.type === 'peer_joined' || data.type === 'peer_ready') {
          remotePresent = true;
          if (data.type === 'peer_joined' && accepted) {
            mediaConnected = false;
            sendSignal({ type: 'peer_ready' });
          }
          scheduleNegotiation();
          return;
        }

        if (data.type === 'peer_media_ready') {
          // Each side reports its own transport once. Never echo the peer.
          return;
        }

        if (data.type === 'call_in_progress' && data.connected_at) {
          serverConnectedAtRef.current = data.connected_at;
          if (mediaConnected || pc?.connectionState === 'connected' || ['connected', 'completed'].includes(pc?.iceConnectionState)) {
            markConnected(data.connected_at);
          }
          return;
        }

        if (data.type === 'media_state') {
          setRemoteMediaState({
            audioMuted: Boolean(data.audioMuted),
            videoMuted: Boolean(data.videoMuted),
            videoUnavailable: Boolean(data.videoUnavailable),
          });
          return;
        }

        if (data.type === 'ice_restart' && !isExpert) {
          restartTransport();
          return;
        }

        if (data.type === 'offer' && pc && !mediaFallback && accepted) {
          enqueueSignal(async () => {
            const offerCollision = makingOffer || (pc.signalingState && pc.signalingState !== 'stable');
            ignoreOffer = !polite && offerCollision;
            if (ignoreOffer) return;

            if (offerCollision && typeof pc.setLocalDescription === 'function') {
              try {
                await pc.setLocalDescription({ type: 'rollback' });
              } catch {
                // Proceed directly if browser applies remote offer over implicit rollback
              }
            }

            await pc.setRemoteDescription(data.sdp);
            await flushCandidates();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({ type: 'answer', sdp: pc.localDescription });
          });
          return;
        }

        if (data.type === 'answer' && pc && !mediaFallback && accepted) {
          ignoreOffer = false;
          enqueueSignal(async () => {
            if (pc.signalingState && pc.signalingState !== 'have-local-offer') return;
            await pc.setRemoteDescription(data.sdp);
            await flushCandidates();
          });
          return;
        }

        if (data.type === 'ice_candidate' && pc && !mediaFallback && data.candidate) {
          enqueueSignal(async () => {
            if (ignoreOffer) return;
            if (pc.remoteDescription) {
              await pc.addIceCandidate(data.candidate).catch(() => {});
            } else if (candidateBuffer.length < 150) {
              candidateBuffer.push(data.candidate);
            }
          });
          return;
        }

        if (data.type === 'chat_message') {
          setChatMessages((prev) => [...prev, data.message].slice(-200));
          setUnreadCount((prev) => prev + 1);
          return;
        }

        if (data.type === 'chat_ack') {
          setChatMessages((prev) =>
            prev.map((m) =>
              String(m.id) === data.id && m.mine
                ? { ...m, delivery: data.relayed ? 'Relayed' : 'Not relayed — retry when peer joins' }
                : m
            )
          );
          return;
        }

        if (data.type === 'call_declined') {
          finishTerminal('missed');
          return;
        }
        if (data.type === 'call_cancelled') {
          finishTerminal('cancelled');
          return;
        }
        if (data.type === 'call_completed') {
          finishTerminal('completed');
          return;
        }

        if (data.type === 'peer_left') {
          remotePresent = false;
          setChatReady(false);
          const p2pStillLive =
            pc &&
            (pc.connectionState === 'connected' ||
              ['connected', 'completed'].includes(pc.iceConnectionState));
          if (!p2pStillLive) {
            mediaConnected = false;
            setCallState('disconnected');
            setStatusMessage(txt('disconnected'));
          }
        }
      };

      socket.onerror = () => {
        if (!mounted || terminalRef.current) return;
        setLastConnectionError('ws_error');
      };

      socket.onclose = (event) => {
        if (!mounted) return;
        authenticatedRef.current = false;
        setIsSignalingOpen(false);
        setChatReady(false);
        clearInterval(pingTimer);
        clearTimeout(authDeadline);
        setChatMessages((prev) =>
          prev.map((m) => (m.delivery === 'Sending' ? { ...m, delivery: 'Delivery unknown' } : m))
        );
        if (terminalRef.current) return;
        if ([4403, 4409].includes(event.code)) {
          setCallState('failed');
          setLastConnectionError(`ws_closed_${event.code}`);
          setStatusMessage('Session access changed. Check consultation status or sign in again.');
          return;
        }
        if (event.code && event.code !== 1000) {
          setLastConnectionError(`ws_reconnecting_${event.code}`);
        }
        const p2pStillLive =
          pc &&
          (pc.connectionState === 'connected' ||
            ['connected', 'completed'].includes(pc.iceConnectionState));
        if (!p2pStillLive) {
          setCallState((prev) => (prev === 'ended' ? 'ended' : 'reconnecting'));
          setStatusMessage(txt('reconnecting'));
        }
        if (retries < 5) {
          const forceRefresh = event.code === 4401;
          const delay = Math.min(8000, 800 * 2 ** retries);
          retries += 1;
          resumeSocket = () => {
            clearTimeout(retryTimer);
            if (!mounted || terminalRef.current || navigator.onLine === false) return;
            resumeSocket = null;
            ensureTokenAndConnect(forceRefresh);
          };
          retryTimer = setTimeout(resumeSocket, delay);
        } else {
          setCallState('failed');
          setLastConnectionError('ws_max_retries');
          setStatusMessage(txt('failed'));
        }
      };
    };

    const setup = async () => {
      const RTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;

      const fetchIceConfig = async () => {
        try {
          const { data } = await api.get('/consultations/ice-servers', {
            params: callId ? { call_id: callId } : undefined,
            timeout: 10000,
          });
          const normalized = normalizeIceConfig(data);
          if (mounted) {
            setIceInfo({
              turnConfigured: normalized.turnConfigured,
              credentialMode: normalized.credentialMode,
            });
          }
          return normalized.rtcConfig;
        } catch {
          return DEFAULT_RTC_CONFIG;
        }
      };

      if (!mediaFallback && RTC) {
        try {
          const [rtcConfig, stream] = await Promise.all([
            fetchIceConfig(),
            initLocalMedia(isVideoMutedRef.current, facingModeRef.current, runId),
          ]);
          if (!mounted || terminalRef.current) {
            stream?.getTracks?.().forEach((tr) => tr.stop());
            return;
          }

          relayAvailable = rtcConfig.iceServers?.some(server =>
            [server.urls].flat().some(url => /^turns?:/i.test(url)));
          pc = new RTC(rtcConfig);
          peerConnection.current = pc;

          pc.onsignalingstatechange = () => {
            if (!mounted) return;
            setSignalingState(pc.signalingState);
          };

          pc.onconnectionstatechange = () => {
            if (!mounted) return;
            setPeerConnectionState(pc.connectionState);
            if (pc.connectionState === 'connected') {
              attemptedIceRestart = false;
              markConnected();
            } else if (pc.connectionState === 'disconnected') {
              mediaConnected = false;
              setCallState('reconnecting');
              setStatusMessage(txt('reconnecting'));
              clearTimeout(iceRestartTimer);
              iceRestartTimer = setTimeout(() => {
                if (!mounted || pc.connectionState !== 'disconnected' || mediaFallback) return;
                restartTransport();
              }, 2000);
            } else if (pc.connectionState === 'failed') {
              restartTransport();
            }
          };

          pc.oniceconnectionstatechange = () => {
            if (!mounted) return;
            setIceConnectionState(pc.iceConnectionState);
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              attemptedIceRestart = false;
              markConnected();
            } else if (pc.iceConnectionState === 'disconnected') {
              setCallState((prev) => (prev === 'ended' ? prev : 'reconnecting'));
            } else if (pc.iceConnectionState === 'failed') {
              restartTransport();
            }
          };

          pc.onicecandidate = (event) => {
            const payload = serializeIceCandidate(event.candidate);
            if (payload) sendSignal({ type: 'ice_candidate', candidate: payload });
          };

          pc.onnegotiationneeded = () => {
            if (accepted && remotePresent && !makingOffer && pc.signalingState === 'stable') {
              enqueueSignal(() => sendOffer(false));
            }
          };

          pc.ontrack = (event) => {
            if (!mounted || !event.track) return;
            const track = event.track;
            const nextStream = mergeTrackIntoStream(remoteStreamRef.current, track);
            remoteStreamRef.current = nextStream;

            const syncTrackFlags = () => {
              if (!mounted || !remoteStreamRef.current) return;
              const aTracks = remoteStreamRef.current.getAudioTracks?.() || [];
              const vTracks = remoteStreamRef.current.getVideoTracks?.() || [];
              setHasRemoteAudio(aTracks.some((tr) => tr.readyState !== 'ended'));
              setHasRemoteVideo(vTracks.some((tr) => tr.readyState !== 'ended' && !tr.muted));
            };

            track.onunmute = syncTrackFlags;
            track.onmute = syncTrackFlags;
            track.onended = syncTrackFlags;
            syncTrackFlags();
            setRemoteStream(nextStream);
          };

          if (stream) {
            const hasAudio = stream.getAudioTracks?.().length > 0;
            const hasVideo = stream.getVideoTracks?.().length > 0;
            stream.getTracks().forEach((track) => pc.addTrack(track, stream));
            if (!hasAudio && typeof pc.addTransceiver === 'function') {
              pc.addTransceiver('audio', { direction: 'recvonly' });
            }
            if (!hasVideo && typeof pc.addTransceiver === 'function') {
              pc.addTransceiver('video', { direction: 'recvonly' });
            }
          } else {
            // Mic/camera denied or unavailable: still attach recvonly transceivers so peer media can be heard/seen
            if (typeof pc.addTransceiver === 'function') {
              pc.addTransceiver('audio', { direction: 'recvonly' });
              pc.addTransceiver('video', { direction: 'recvonly' });
            }
          }
        } catch (err) {
          setLastConnectionError(err?.name || 'rtc_setup_failed');
          enterTextFallback(txt('errMediaUnsupported'), 'rtc_setup_failed');
        }
      } else {
        enterTextFallback(
          txt(callType === 'text' ? 'text' : 'errMediaUnsupported'),
          callType === 'text' ? '' : 'webrtc_unsupported'
        );
      }

      if (mounted) {
        await ensureTokenAndConnect(false);
      }
    };

    const resumeOnline = () => resumeSocket?.();
    window.addEventListener('online', resumeOnline);
    setup();

    const statusPollTimer = callId
      ? setInterval(async () => {
          try {
            const { data } = await api.get(`/consultations/call/${callId}/status`);
            if (!mounted) return;
            if (data.connected_at) serverConnectedAtRef.current = data.connected_at;
            if (['completed', 'cancelled', 'missed', 'declined', 'expired'].includes(data.status)) {
              finishTerminal(data.status);
            } else if (['accepted', 'in_progress'].includes(data.status) && !accepted) {
              accepted = true;
              setCallState(remotePresent ? 'connecting' : 'ringing');
              sendSignal({ type: 'peer_ready' });
              scheduleNegotiation();
            }
          } catch {
            // HTTP poll glitch is not terminal
          }
        }, 4000)
      : null;

    return () => {
      mounted = false;
      window.removeEventListener('online', resumeOnline);
      clearTimeout(authDeadline);
      setupRunRef.current += 1;
      authenticatedRef.current = false;
      clearInterval(pingTimer);
      clearInterval(statusPollTimer);
      clearTimeout(retryTimer);
      clearTimeout(offerTimer);
      clearTimeout(fallbackOfferTimer);
      clearTimeout(mediaTimeoutTimer);
      clearTimeout(iceRestartTimer);
      releaseAllMedia();
      pc?.close?.();
      socket?.close?.();
    };
  }, [roomName, callId, callType, initLocalMedia, isExpert, currentUser?.id, connectionAttempt, releaseAllMedia, sendMediaState, txt]);

  // Synchronized Call Timer (starts STRICTLY once WebRTC connection is established)
  useEffect(() => {
    if (callState !== 'connected') return;
    const syncTimer = () => {
      setCallDuration(
        computeElapsedSeconds(serverConnectedAtRef.current, localConnectedAtRef.current)
      );
    };
    syncTimer();
    const interval = setInterval(syncTimer, 500);
    return () => clearInterval(interval);
  }, [callState]);

  // Periodic Real-Time Diagnostics & Adaptive Network Quality Management
  useEffect(() => {
    if (callState !== 'connected' || !peerConnection.current) return;
    poorNetworkStreakRef.current = 0;

    let stopped = false, timer;
    lastDiagSnapshotRef.current = null;
    setDiagnostics(prev => ({...prev, networkQuality:'unknown'}));
    const sampleStats = async () => {
      const pc = peerConnection.current;
      if (!pc) return;
      const stats = await extractPeerDiagnostics(pc, lastDiagSnapshotRef.current);
      if (stopped || !stats || peerConnection.current !== pc) return;
      lastDiagSnapshotRef.current = stats;
      setDiagnostics((prev) => ({
        ...prev,
        ...stats,
      }));
      await adaptVideoSenderBitrate(pc, stats.networkQuality);

      if (stopped || peerConnection.current !== pc) return;
      if (stats.networkQuality === 'poor' && !isVideoMutedRef.current && !screenTrackRef.current) {
        poorNetworkStreakRef.current += 1;
        if (poorNetworkStreakRef.current >= 3) {
          const videoTrack = streamRef.current?.getVideoTracks?.()[0];
          if (videoTrack && videoTrack.enabled) {
            videoTrack.enabled = false;
            autoPausedVideoRef.current = true;
            setIsVideoMuted(true);
            setWeakNetworkPausedVideo(true);
            sendMediaState(isAudioMutedRef.current, true, false);
          }
        }
      } else {
        poorNetworkStreakRef.current = 0;
      }
    };

    async function monitor() {
      await sampleStats();
      if (!stopped) timer = setTimeout(monitor, 1500);
    }
    monitor();
    return () => { stopped = true; clearTimeout(timer); };
  }, [callState, sendMediaState]);

  // Bind Remote Audio (dedicated unmuted <audio>) + Remote Video (muted visual-only <video>)
  const attemptAudioUnlock = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !audioEl.srcObject || typeof audioEl.play !== 'function') return;
    audioEl.muted = false;
    try {
      Promise.resolve(audioEl.play())
        .then(() => setAudioPlaybackBlocked(false))
        .catch((err) => {
          if (err?.name === 'NotAllowedError' || /user.*(gesture|interact)|autoplay/i.test(String(err?.message || ''))) {
            setAudioPlaybackBlocked(true);
          }
        });
    } catch (err) {
      if (err?.name === 'NotAllowedError' || /user.*(gesture|interact)|autoplay/i.test(String(err?.message || ''))) {
        setAudioPlaybackBlocked(true);
      }
    }
  }, []);

  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (audioEl && remoteStream) {
      const audioOnly = extractAudioOnlyStream(remoteStream);
      audioEl.srcObject = audioOnly;
      audioEl.defaultMuted = false;
      audioEl.muted = false;
      if (audioOnly) {
        attemptAudioUnlock();
      }
    }

    const videoEl = remoteVideoRef.current;
    if (videoEl && remoteStream) {
      videoEl.srcObject = remoteStream;
      videoEl.defaultMuted = true;
      videoEl.muted = true; // Audio is played cleanly by remoteAudioRef to avoid echo and autoplay blocking
      try {
        Promise.resolve(videoEl.play?.()).catch(() => {});
      } catch {
        // Ignore muted video preview play rejection
      }
    }
  }, [remoteStream, attemptAudioUnlock]);

  // Bind Local PiP Video Stream
  useEffect(() => {
    if (localVideoRef.current && localStream && !isVideoMuted) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.defaultMuted = true;
      localVideoRef.current.muted = true;
      try {
        Promise.resolve(localVideoRef.current.play?.()).catch(() => {});
      } catch {
        // Ignore muted local video play rejection
      }
    }
  }, [localStream, isVideoMuted]);

  // Reconnect Microphone after unplug / permission retry
  const reconnectMicrophone = async () => {
    try {
      const newAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const newAudioTrack = newAudioStream.getAudioTracks()[0];
      if (!newAudioTrack) return;
      newAudioTrack.onended = () => setMicDisconnected(true);

      const sender = peerConnection.current
        ?.getSenders?.()
        ?.find((s) => s.track?.kind === 'audio' || s.receiver?.track?.kind === 'audio');
      if (sender && typeof sender.replaceTrack === 'function') {
        await sender.replaceTrack(newAudioTrack);
      } else if (peerConnection.current) {
        peerConnection.current.addTrack(newAudioTrack, newAudioStream);
      }

      const merged = mergeTrackIntoStream(streamRef.current, newAudioTrack);
      streamRef.current = merged;
      setLocalStream(merged);
      startMicActivityMeter(merged);
      setMicDisconnected(false);
      setPermissionError(null);
      setIsAudioMuted(false);
      sendMediaState(false, isVideoMutedRef.current);
      toast.success(txt('micUnmuted'), { autoClose: 1500 });
    } catch (err) {
      setPermissionError(parseMediaError(err, uiLang).message);
    }
  };

  // Toggle Microphone Mute (ONLY mutes outbound local audio; never touches remote audio playback!)
  const toggleAudio = () => {
    const stream = streamRef.current || localStream;
    const audioTrack = stream?.getAudioTracks?.()[0];
    if (!audioTrack) {
      reconnectMicrophone();
      return;
    }
    audioTrack.enabled = !audioTrack.enabled;
    const muted = !audioTrack.enabled;
    setIsAudioMuted(muted);
    sendMediaState(muted, isVideoMutedRef.current);
    toast.info(txt(muted ? 'micMuted' : 'micUnmuted'), { autoClose: 1500 });
  };

  // A voice call can acquire a camera later. Never replace its microphone.
  const changeCamera = async (flip = false) => {
    const pc = peerConnection.current;
    if (!pc || cameraBusy.current || screenTrackRef.current || terminalRef.current) return;
    const previous = streamRef.current?.getVideoTracks?.()[0];
    const current = previous && previous.readyState !== 'ended';
    const run = setupRunRef.current;
    const stale = () => setupRunRef.current !== run || terminalRef.current || peerConnection.current !== pc;
    if (flip && (!current || isVideoMutedRef.current)) return;
    setWeakNetworkPausedVideo(false);
    autoPausedVideoRef.current = false;
    if (!flip && current) {
      previous.enabled = !previous.enabled;
      const off = !previous.enabled;
      isVideoMutedRef.current = off;
      setIsVideoMuted(off);
      sendMediaState(isAudioMutedRef.current, off, false);
      toast.info(txt(off ? 'cameraTurnedOff' : 'cameraTurnedOn'), { autoClose: 1500 });
      return;
    }
    cameraBusy.current = true;
    setChangingCamera(true);
    const next = flip ? (facingMode === 'user' ? 'environment' : 'user') : facingMode;
    let camera;
    try {
      const acquire = () => navigator.mediaDevices.getUserMedia({ audio:false, video:{
        facingMode:flip ? {exact:next} : {ideal:next},
        width:{ideal:640,max:1280}, height:{ideal:480,max:720}, frameRate:{ideal:20,max:24},
      }});
      try { camera = await acquire(); }
      catch (error) {
        if (!flip || stale() || error.name !== 'NotReadableError') throw error;
        // Some mobile browsers cannot open both cameras simultaneously.
        previous.stop();
        camera = await acquire();
      }
      if (stale()) { camera.getTracks().forEach(t => t.stop()); return; }
      const track = camera.getVideoTracks()[0];
      if (!track) throw new Error('Camera unavailable');
      const slot = pc.getTransceivers?.().find(t => !t.stopped && t.receiver?.track?.kind === 'video');
      const sender = slot?.sender || pc.getSenders?.().find(t => t.track?.kind === 'video');
      if (sender?.replaceTrack) {
        await sender.replaceTrack(track);
        if (slot && ['recvonly','inactive'].includes(slot.direction)) slot.direction = 'sendrecv';
      } else pc.addTrack(track, camera);
      if (stale()) { track.stop(); return; }
      previous?.stop();
      const merged = mergeTrackIntoStream(streamRef.current, track);
      originalVideoTrackRef.current = track;
      streamRef.current = merged;
      setLocalStream(merged);
      setFacingMode(next);
      isVideoMutedRef.current = false;
      setIsVideoMuted(false);
      sendMediaState(isAudioMutedRef.current, false, false);
      toast.info(txt(!flip ? 'cameraTurnedOn' : next === 'environment' ? 'cameraSwitchedBack' : 'cameraSwitchedFront'), {autoClose:1500});
    } catch (error) {
      camera?.getTracks().forEach(t => t.stop());
      if (stale()) return;
      if (!previous || previous.readyState === 'ended') {
        isVideoMutedRef.current = true;
        setIsVideoMuted(true);
        sendMediaState(isAudioMutedRef.current, true, true);
      }
      toast.error(parseMediaError(error, uiLang).message);
    } finally {
      cameraBusy.current = false;
      setChangingCamera(false);
    }
  };
  const toggleVideo = () => changeCamera(false);
  const flipCamera = () => changeCamera(true);

  // Screen Sharing
  const stopScreenShare = () => {
    if (screenTrackRef.current) {
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }
    if (originalVideoTrackRef.current && peerConnection.current) {
      const sender = peerConnection.current
        .getSenders?.()
        ?.find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        sender.replaceTrack(originalVideoTrackRef.current);
      }
      if (localVideoRef.current && streamRef.current) {
        localVideoRef.current.srcObject = streamRef.current;
      }
    }
    setIsScreenSharing(false);
    toast.info('Screen sharing stopped');
  };

  const toggleScreenShare = async () => {
    if (!isScreenSharing) {
      try {
        if (!navigator?.mediaDevices?.getDisplayMedia) {
          toast.error('Screen sharing is not supported on this device/browser');
          return;
        }
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = screenStream.getVideoTracks()[0];
        screenTrackRef.current = screenTrack;

        if (peerConnection.current) {
          const sender = peerConnection.current
            .getSenders?.()
            ?.find((s) => s.track && s.track.kind === 'video');
          if (sender) {
            sender.replaceTrack(screenTrack);
          }
        }

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
        }

        screenTrack.onended = () => stopScreenShare();
        setIsScreenSharing(true);
        toast.success('Sharing screen with peer');
      } catch (err) {
        console.warn('Screen share cancelled/failed:', err);
      }
    } else {
      stopScreenShare();
    }
  };

  // Send In-Call Chat Message
  const handleSendMessage = (e) => {
    e.preventDefault();
    if (!newMessage.trim() || !chatReady || !authenticatedRef.current || ws.current?.readyState !== WebSocket.OPEN) {
      return;
    }

    const msgObj = {
      id: String(Date.now()) + Math.random().toString(36).slice(2),
      mine: true,
      delivery: 'Sending',
      sender: displayName,
      role: isExpert ? 'expert' : 'farmer',
      text: newMessage.trim(),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages((prev) => [...prev, msgObj].slice(-200));

    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      try {
        ws.current.send(JSON.stringify({ type: 'chat_message', message: msgObj }));
      } catch {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === msgObj.id ? { ...m, delivery: 'Not sent' } : m))
        );
      }
    }
    setNewMessage('');
  };

  // Fullscreen Toggle
  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // End Call Handler (releases hardware tracks and closes peer connection immediately)
  const handleHangup = () => {
    terminalRef.current = true;
    releaseAllMedia();
    peerConnection.current?.close?.();
    try {
      ws.current?.close?.();
    } catch {
      // Ignore socket close error
    }
    setCallState('ended');
    if (onEndCall) {
      onEndCall();
    }
  };

  const remoteShowVideo =
    Boolean(remoteStream) &&
    hasRemoteVideo &&
    !remoteMediaState.videoMuted &&
    !remoteMediaState.videoUnavailable;

  const isRetryVisible =
    !isSignalingOpen || callState === 'reconnecting' || callState === 'failed' || callState === 'disconnected';

  return (
    <div
      ref={containerRef}
      data-testid={isExpert ? 'expert-jitsi-meeting' : 'jitsi-meeting-mock'}
      data-connection-status={connectionStatus}
      data-call-state={callState}
      className="relative w-full h-[85vh] min-h-[460px] sm:min-h-[560px] bg-gray-950 rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col select-none border border-gray-800"
    >
      {/* Dedicated unmuted remote audio playback element for reliable audio across video & audio-only calls */}
      <audio
        ref={remoteAudioRef}
        data-testid="remote-audio-player"
        autoPlay
        playsInline
        className="sr-only"
      />

      {isRetryVisible && (
        <button
          type="button"
          onClick={() => setConnectionAttempt((n) => n + 1)}
          className="absolute top-16 right-3 z-40 bg-gray-800 hover:bg-gray-700 text-white border border-gray-600 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer"
        >
          Retry connection
        </button>
      )}
      {callType === 'text' && (
        <div className="absolute top-16 left-3 z-30 text-xs text-white bg-gray-800 rounded-lg px-3 py-2">
          Text consultation • no camera or microphone
        </div>
      )}

      {/* Compatibility test markers */}
      <span data-testid={isExpert ? 'expert-room-name' : 'jitsi-room-name'} className="hidden">
        {roomName}
      </span>
      <span data-testid={isExpert ? 'expert-display-name' : 'jitsi-user-name'} className="hidden">
        {currentUser?.displayName || displayName}
      </span>
      <button
        data-testid={isExpert ? 'expert-leave-call' : 'end-call-btn'}
        onClick={handleHangup}
        className="hidden"
        aria-hidden="true"
      >
        End Call
      </button>

      {/* ─── Top Header Bar ─── */}
      <div className="bg-gradient-to-b from-gray-950/90 to-gray-950/40 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-white/10 z-20 text-white">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex items-center gap-2 px-2.5 py-1 rounded-full border ${
              callState === 'connected'
                ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                : callState === 'failed' || callState === 'ended'
                ? 'bg-red-500/20 border-red-500/30 text-red-300'
                : 'bg-amber-500/20 border-amber-500/30 text-amber-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                callState === 'connected'
                  ? 'bg-emerald-400 animate-pulse'
                  : callState === 'failed' || callState === 'ended'
                  ? 'bg-red-400'
                  : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span className="text-xs font-bold uppercase tracking-wider flex items-center gap-1 whitespace-nowrap">
              <ShieldCheck size={12} />
              Dr Agri AI Direct Call
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-gray-300 truncate">
            <span className="font-semibold text-white truncate">{remoteDisplayName}</span>
            <span>•</span>
            <span className="text-gray-400 font-mono text-xs">
              Room: {String(roomName || '').slice(0, 12)}...
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Accurate Call Duration (starts strictly at 00:00 once connected) */}
          <div
            data-testid="webrtc-call-timer"
            className={`bg-white/10 border border-white/15 px-3 py-1 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 shadow-sm ${
              callState === 'connected' ? 'text-emerald-400' : 'text-gray-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                callState === 'connected' ? 'bg-emerald-400 animate-ping' : 'bg-gray-500'
              }`}
            />
            {formatDuration(callDuration)}
          </div>

          {/* Diagnostics Toggle */}
          <button
            type="button"
            onClick={() => setShowDiagnostics((prev) => !prev)}
            title="Toggle WebRTC Diagnostics Panel"
            className={`px-2.5 py-1 rounded-lg border text-xs font-mono flex items-center gap-1.5 transition cursor-pointer ${
              showDiagnostics
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-white/10 hover:bg-white/20 text-gray-300 border-white/10'
            }`}
          >
            <Activity
              size={13}
              className={
                callState === 'connected'
                  ? 'text-emerald-400'
                  : isSignalingOpen
                  ? 'text-amber-300'
                  : 'text-red-400'
              }
            />
            <span className="hidden sm:inline">Diagnostics</span>
          </button>

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white transition cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>

          {/* Finish Consultation Button */}
          <button
            type="button"
            onClick={handleHangup}
            className="bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-bold px-3.5 py-1.5 rounded-xl transition shadow-md flex items-center gap-1.5 cursor-pointer"
          >
            <PhoneOff size={14} />
            <span className="hidden sm:inline">Finish Call</span>
            <span className="sm:hidden">End</span>
          </button>
        </div>
      </div>

      {/* ─── WebRTC Diagnostics Overlay Panel ─── */}
      {showDiagnostics && (
        <div
          data-testid="webrtc-diagnostics-panel"
          className="absolute top-14 left-4 right-4 sm:right-auto sm:w-[410px] bg-gray-900/95 backdrop-blur-xl border border-emerald-500/30 rounded-2xl p-4 z-40 text-xs shadow-2xl text-gray-300 font-mono space-y-2 max-h-[70vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2 text-white">
            <span className="font-bold flex items-center gap-1.5 text-emerald-400">
              <Activity size={14} /> WebRTC Diagnostics
            </span>
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              className="text-gray-400 hover:text-white p-0.5 rounded"
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-gray-500 block">Room ID:</span>
              <span className="text-white truncate block">{roomName}</span>
            </div>
            <div>
              <span className="text-gray-500 block">Call Lifecycle:</span>
              <span
                className={`font-bold capitalize ${
                  callState === 'connected'
                    ? 'text-emerald-400'
                    : callState === 'failed' || callState === 'ended'
                    ? 'text-red-400'
                    : 'text-amber-300'
                }`}
              >
                {callState}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">WS Gateway / SDP State:</span>
              <span className={isSignalingOpen ? 'text-emerald-400' : 'text-red-400'}>
                {isSignalingOpen ? `Open (${signalingState})` : 'Disconnected'}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Peer / ICE State:</span>
              <span className="text-white capitalize">
                {peerConnectionState} / {iceConnectionState}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Local Tracks:</span>
              <span className="text-white">
                {localStream?.getAudioTracks?.().length > 0
                  ? isAudioMuted
                    ? 'Mic Muted'
                    : 'Mic Live'
                  : 'No Mic'}
                ,{' '}
                {localStream?.getVideoTracks?.().length > 0
                  ? isVideoMuted
                    ? 'Cam Off'
                    : 'Cam Live'
                  : 'No Cam'}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Remote Tracks:</span>
              <span className="text-white">
                Audio: {hasRemoteAudio ? 'Live' : 'Waiting'} • Video:{' '}
                {hasRemoteVideo ? (remoteMediaState.videoMuted ? 'Paused' : 'Live') : 'Waiting'}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Audio Packets (Tx / Rx):</span>
              <span className="text-white">
                {diagnostics.audioPacketsSent} / {diagnostics.audioPacketsReceived}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Mic Input Level:</span>
              <span className="text-emerald-300">{diagnostics.micActivity}%</span>
            </div>
            <div>
              <span className="text-gray-500 block">Latency / Packet Loss:</span>
              <span className="text-white">
                {diagnostics.rttMs !== null ? `${diagnostics.rttMs} ms` : '—'} • {diagnostics.packetLossPct}%
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Candidate / TURN Relay:</span>
              <span className="text-white">
                {diagnostics.localCandidateType || 'none'} → {diagnostics.remoteCandidateType || 'none'} (
                {diagnostics.usingTurnRelay
                  ? txt('turnActive')
                  : iceInfo.turnConfigured
                  ? txt('directP2p')
                  : 'STUN only'}
                )
              </span>
            </div>
            <div className="col-span-2 border-t border-white/10 pt-1.5">
              <span className="text-gray-500 block">Status / Last Error:</span>
              <span className="text-gray-300 break-words">
                {statusMessage}
                {lastConnectionError ? ` (${lastConnectionError})` : ''}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ─── Actionable Permission / Hardware / Autoplay / Weak-Network Banners ─── */}
      {permissionError && (
        <div
          role="alert"
          className="bg-amber-500/20 border-b border-amber-500/30 px-4 py-2 text-amber-100 text-xs flex items-center justify-between z-30"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-amber-400" />
            <span>{permissionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setConnectionAttempt((n) => n + 1)}
            className="underline font-bold hover:text-white ml-3 shrink-0 cursor-pointer"
          >
            Retry Permission
          </button>
        </div>
      )}

      {micDisconnected && (
        <div className="bg-red-500/25 border-b border-red-500/40 px-4 py-2 text-red-100 text-xs flex items-center justify-between z-30">
          <span>{txt('micDisconnected')}</span>
          <button
            type="button"
            onClick={reconnectMicrophone}
            className="underline font-bold hover:text-white ml-3 shrink-0 cursor-pointer"
          >
            {txt('reconnectMic')}
          </button>
        </div>
      )}

      {audioPlaybackBlocked && (
        <div className="bg-emerald-600 text-white px-4 py-2.5 text-xs font-bold flex items-center justify-between z-30 shadow-lg">
          <div className="flex items-center gap-2">
            <Volume2 size={16} className="shrink-0 animate-bounce" />
            <span>{txt('audioBlockedHint')}</span>
          </div>
          <button
            type="button"
            onClick={attemptAudioUnlock}
            className="bg-white text-emerald-900 px-3 py-1 rounded-lg font-extrabold ml-3 shrink-0 cursor-pointer"
          >
            {txt('tapEnableAudio')}
          </button>
        </div>
      )}

      {weakNetworkPausedVideo && (
        <div className="bg-amber-500/20 border-b border-amber-500/30 px-4 py-2 text-amber-100 text-xs flex items-center justify-between z-30">
          <div className="flex items-center gap-2">
            <Wifi size={14} className="text-amber-300 shrink-0" />
            <span>{txt('weakNetworkAudioOnly')}</span>
          </div>
          <button
            type="button"
            onClick={toggleVideo}
            className="underline font-bold hover:text-white ml-3 shrink-0 cursor-pointer"
          >
            {txt('resumeVideo')}
          </button>
        </div>
      )}

      {callState === 'connected' && (
        <div data-testid="network-quality" className="flex items-center justify-center gap-2 bg-slate-950 text-xs text-white py-1.5">
          <Wifi size={14} className={diagnostics.networkQuality === 'poor' ? 'text-red-400' :
            diagnostics.networkQuality === 'fair' ? 'text-amber-300' :
            diagnostics.networkQuality === 'good' ? 'text-emerald-300' : 'text-gray-400'}/>
          {txt('quality_' + diagnostics.networkQuality)}
          {diagnostics.rttMs != null && diagnostics.networkQuality !== 'unknown' && <span>· {diagnostics.rttMs} ms</span>}
          {diagnostics.usingTurnRelay && diagnostics.networkQuality !== 'unknown' && <span>· {txt('turnActive')}</span>}
        </div>
      )}
      {/* ─── Video & Participant Arena ─── */}
      <div className="relative flex-1 w-full h-full bg-black overflow-hidden flex items-center justify-center">
        {/* Remote Video Stream (muted visually because dedicated <audio> handles sound) */}
        <video
          ref={remoteVideoRef}
          data-testid="remote-video-player"
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            remoteShowVideo ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Remote Avatar / Audio-Only / Connecting Screen */}
        {!remoteShowVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white bg-gradient-to-b from-gray-900 via-gray-950 to-black">
            <div className="relative mb-6">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-emerald-600/20 border-2 border-emerald-500/40 flex items-center justify-center shadow-[0_0_50px_rgba(16,185,129,0.2)]">
                <span className="text-3xl sm:text-4xl font-black text-emerald-400">
                  {remoteDisplayName.slice(0, 2).toUpperCase()}
                </span>
              </div>
              <span
                className={`absolute bottom-1 right-1 w-5 h-5 rounded-full border-2 border-gray-950 ${
                  callState === 'connected'
                    ? 'bg-emerald-500'
                    : callState === 'failed' || callState === 'ended' || callState === 'disconnected'
                    ? 'bg-red-500'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
            </div>

            <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white mb-2">
              {callState === 'connected'
                ? remoteDisplayName
                : callState === 'connecting'
                ? txt('connecting')
                : callState === 'reconnecting'
                ? txt('reconnecting')
                : callState === 'disconnected'
                ? txt('disconnected')
                : callState === 'failed'
                ? txt('failed')
                : callState === 'ended'
                ? txt('ended')
                : callState === 'text'
                ? txt('text')
                : callState === 'ringing'
                ? txt('ringing')
                : txt('calling')}
            </h3>

            <p className="text-xs sm:text-sm text-gray-400 max-w-md leading-relaxed mb-6">
              {callState === 'connected'
                ? remoteMediaState.audioMuted
                  ? txt('peerMicMuted')
                  : hasRemoteAudio
                  ? txt('peerCameraOff')
                  : statusMessage
                : statusMessage ||
                  (isExpert
                    ? 'Waiting for the farmer to join the accepted consultation.'
                    : 'Waiting for the verified expert. Media timer starts once connected.')}
            </p>

            <div
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold border ${
                callState === 'connected'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : callState === 'failed' || callState === 'ended'
                  ? 'bg-red-500/10 border-red-500/25 text-red-300'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  callState === 'connected'
                    ? 'bg-emerald-400 animate-pulse'
                    : callState === 'failed' || callState === 'ended'
                    ? 'bg-red-400'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
              {callState === 'connected'
                ? hasRemoteAudio
                  ? txt(diagnostics.usingTurnRelay ? 'turnActive' : 'connected')
                  : txt('connecting')
                : callState === 'failed'
                ? txt('failed')
                : callState === 'reconnecting'
                ? txt('reconnecting')
                : callState === 'disconnected'
                ? txt('disconnected')
                : callState === 'text'
                ? txt('text')
                : txt(callState)}
            </div>
          </div>
        )}

        {/* Local Video Picture-in-Picture (PiP) */}
        <div className="absolute bottom-20 right-4 sm:bottom-24 sm:right-6 w-32 h-44 sm:w-44 sm:h-60 bg-gray-900 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 z-20 flex flex-col">
          <video
            ref={localVideoRef}
            data-testid="local-video-player"
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => {
              e.currentTarget.defaultMuted = true;
              e.currentTarget.muted = true;
              try {
                Promise.resolve(e.currentTarget.play?.()).catch(() => {});
              } catch {
                // Ignore
              }
            }}
            className={`w-full h-full object-cover ${
              facingMode === 'user' ? 'transform -scale-x-100' : ''
            } ${isVideoMuted ? 'hidden' : 'block'}`}
          />
          {isVideoMuted && (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gray-800 text-gray-400 p-2 text-center">
              <VideoOff size={24} className="mb-1 text-gray-500" />
              <span className="text-xs font-semibold text-gray-300">Camera Off</span>
            </div>
          )}
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none">
            <span className="bg-black/60 backdrop-blur-md text-white text-xs font-bold px-2 py-0.5 rounded-md truncate max-w-[80px]">
              You
            </span>
            {isAudioMuted && (
              <span className="bg-red-500/80 text-white p-1 rounded-md">
                <MicOff size={10} />
              </span>
            )}
          </div>
        </div>

        {/* In-Call Chat Slide-Out Drawer */}
        {isChatOpen && (
          <div className="absolute top-0 right-0 bottom-16 sm:bottom-20 w-80 max-w-[90vw] bg-gray-900/95 backdrop-blur-xl border-l border-white/10 z-30 flex flex-col shadow-2xl">
            <div className="p-3.5 border-b border-white/10 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <MessageSquare size={16} className="text-emerald-400" />
                <h4 className="text-xs font-bold uppercase tracking-wider">In-Call Messages</h4>
              </div>
              <button
                type="button"
                onClick={() => setIsChatOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 p-3 overflow-y-auto space-y-3">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-gray-500 p-4">
                  <Sparkles size={24} className="mb-2 text-emerald-500/40" />
                  <p className="text-xs font-medium">No messages yet.</p>
                  <p className="text-xs text-gray-600 mt-1">
                    Send chemical dosages, medicine names, or quick notes here during your call.
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isMe = msg.mine === true;
                  return (
                    <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <span className="text-xs text-gray-400 mb-0.5 px-1">{msg.sender}</span>
                      <div
                        className={`rounded-2xl px-3.5 py-2 text-xs max-w-[85%] break-words leading-relaxed ${
                          isMe
                            ? 'bg-emerald-600 text-white rounded-tr-none'
                            : 'bg-gray-800 text-gray-200 rounded-tl-none border border-white/10'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <span className="text-xs text-gray-500 mt-0.5 px-1">
                        {msg.time} {msg.delivery && ` · ${msg.delivery}`}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleSendMessage} className="p-3 border-t border-white/10 bg-gray-950/60 flex gap-2">
              <input
                type="text"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                maxLength={1500}
                placeholder="Type a message..."
                className="flex-1 bg-gray-800 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                aria-label="Send message"
                title="Send message"
                disabled={!newMessage.trim() || !chatReady}
                className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white transition"
              >
                <Send size={14} />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* ─── Bottom Floating Action Dock ─── */}
      <div className="bg-gradient-to-t from-gray-950 via-gray-950/95 to-transparent px-4 py-3 sm:py-4 flex items-center justify-center gap-2 sm:gap-4 z-20">
        {/* Toggle Microphone */}
        <button
          type="button"
          onClick={toggleAudio}
          title={isAudioMuted ? 'Unmute Microphone' : 'Mute Microphone'}
          className={`p-3 sm:p-3.5 rounded-2xl transition shadow-lg flex items-center justify-center active:scale-95 cursor-pointer ${
            isAudioMuted
              ? 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500/30'
              : 'bg-white/10 text-white border border-white/15 hover:bg-white/20'
          }`}
        >
          {isAudioMuted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        {/* Toggle Video */}
        <button
          type="button"
          disabled={changingCamera || isScreenSharing}
          onClick={toggleVideo}
          title={isVideoMuted ? 'Turn Camera On' : 'Turn Camera Off'}
          className={`p-3 sm:p-3.5 rounded-2xl transition shadow-lg flex items-center justify-center active:scale-95 cursor-pointer ${
            isVideoMuted
              ? 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500/30'
              : 'bg-white/10 text-white border border-white/15 hover:bg-white/20'
          }`}
        >
          {isVideoMuted ? <VideoOff size={20} /> : <Video size={20} />}
        </button>

        {/* Flip Camera (Mobile) */}
        <button
          type="button"
          disabled={isVideoMuted || changingCamera || isScreenSharing}
          onClick={flipCamera}
          title="Switch Camera (Front/Back)"
          className="p-3 sm:p-3.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition shadow-lg flex items-center justify-center active:scale-95 cursor-pointer"
        >
          <RefreshCw size={20} />
        </button>

        {/* Screen Share */}
        <button
          type="button"
          disabled={changingCamera}
          onClick={toggleScreenShare}
          title={isScreenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
          className={`hidden sm:flex p-3 sm:p-3.5 rounded-2xl transition shadow-lg items-center justify-center active:scale-95 cursor-pointer ${
            isScreenSharing
              ? 'bg-emerald-500 text-white shadow-emerald-500/30'
              : 'bg-white/10 text-white border border-white/15 hover:bg-white/20'
          }`}
        >
          <Monitor size={20} />
        </button>

        {/* In-Call Chat Drawer Toggle */}
        <button
          type="button"
          onClick={() => {
            setIsChatOpen(!isChatOpen);
            setUnreadCount(0);
          }}
          title="In-call chat"
          className={`relative p-3 sm:p-3.5 rounded-2xl transition shadow-lg flex items-center justify-center active:scale-95 cursor-pointer ${
            isChatOpen
              ? 'bg-emerald-500 text-white'
              : 'bg-white/10 text-white border border-white/15 hover:bg-white/20'
          }`}
        >
          <MessageSquare size={20} />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 text-white text-xs font-bold flex items-center justify-center animate-bounce">
              {unreadCount}
            </span>
          )}
        </button>

        {/* End Consultation Button */}
        <button
          type="button"
          onClick={handleHangup}
          title="Finish Consultation"
          className="p-3 sm:p-3.5 px-4 sm:px-6 rounded-2xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-bold transition shadow-xl shadow-red-900/30 flex items-center gap-2 active:scale-95 cursor-pointer"
        >
          <PhoneOff size={20} />
          <span className="text-sm hidden sm:inline">End Consultation</span>
        </button>
      </div>
    </div>
  );
};

export default WebRTCVideoCall;

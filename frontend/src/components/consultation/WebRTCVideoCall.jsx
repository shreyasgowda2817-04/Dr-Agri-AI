import {InvitationProgress} from './ConsultationGuide';
import { useCallWindow } from './ConsultationOutlet';
import { CallSurface, Identity, SelfView } from './CallSurface';
import { ChevronDown, Leaf, ArrowUpRight } from 'lucide-react';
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
  initialInvite = null,
  directory = [],
  onEndCall,
  isExpert = false,
  initialConnectedAt = null,
}) => {
  const { i18n } = useTranslation();
  const uiLang = i18n?.language || currentUser?.preferred_language || 'en';
  // Changing the UI language must not tear down an active peer connection.
  const language = useRef(uiLang);
  language.current = uiLang;
  const txt = useCallback(key => callText(key, language.current), []);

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
  const [revoked,setRevoked] = useState(false);
  const [signalIssue,setSignalIssue] = useState('');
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
  const [invitation,setInvitation] = useState(initialInvite);
  const [acceptedName,setAcceptedName] = useState('');
  const assigned = !isExpert && invitation?.invited_expert_id &&
    directory.find(expert=>expert.id===invitation.invited_expert_id);
  const remoteDisplayName = acceptedName || assigned?.name || (invitation?.queue_total>1 ? 'Agronomy expert' : peerName) || (isExpert ? 'Farmer' : 'Dr. Agri AI Specialist');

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
        const info = parseMediaError({ name: 'UnsupportedError' }, language.current);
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
            const info = parseMediaError(err, language.current);
            setLastConnectionError(`video_fallback:${info.code}`);
            return attached;
          } catch (audioErr) {
            if (runId !== undefined && setupRunRef.current !== runId) return null;
            const parsed = parseMediaError(audioErr, language.current);
            setPermissionError(parsed.message);
            setLastConnectionError(parsed.code);
            setIsVideoMuted(true);
            setIsChatOpen(true);
            return null;
          }
        }
        const parsed = parseMediaError(err, language.current);
        setPermissionError(parsed.message);
        setLastConnectionError(parsed.code);
        setIsChatOpen(true);
        return null;
      }
    },
    [startMicActivityMeter, txt]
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
    setSignalIssue('');
    setIsScreenSharing(false);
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
          setSignalIssue('');
          if (data.connected_at) serverConnectedAtRef.current = data.connected_at;
          accepted = ['accepted', 'in_progress'].includes(data.status);
          remotePresent = Boolean(data.peer_present || data.peer_count >= 2);
          if (mediaConnected) setCallState('connected');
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
          if (!isExpert && typeof data.expert_name==='string') setAcceptedName(data.expert_name.trim());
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
            // A signaling reconnect alone does not invalidate working media.
            if (pc?.connectionState !== 'connected' && !['connected','completed'].includes(pc?.iceConnectionState)) {
              mediaConnected = false;
            }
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
          terminalRef.current = true;
          clearTimeout(mediaTimeoutTimer);
          clearTimeout(iceRestartTimer);
          releaseAllMedia();
          pc?.close?.();
          setRevoked(true);
          setIsChatOpen(false);
          setPermissionError(null);
          setMicDisconnected(false);
          setSignalIssue(event.code===4409 ? 'Call opened elsewhere. Media stopped.' : 'Access changed. Media stopped.');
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
        setSignalIssue('Reconnecting call controls…');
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
          if (!p2pStillLive) setCallState('failed');
          setSignalIssue('Call controls disconnected. Check your network and retry.');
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
            if (!mounted || terminalRef.current) return;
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
            if (!mounted || terminalRef.current) return;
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

    let polling = false;
    const statusPollTimer = callId
      ? setInterval(async () => {
          if (polling || terminalRef.current || navigator.onLine === false) return;
          polling = true;
          try {
            const { data } = await api.get(`/consultations/call/${callId}/status`, {timeout:10000});
            if (!mounted || terminalRef.current) return;
            if (!isExpert && data.invited_expert_id && (!accepted || data.status!=='calling')) {
              setInvitation({...data,receivedAt:Date.now()});
            }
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
          } finally { polling = false; }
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
    if (terminalRef.current) return;
    const run = setupRunRef.current;
    const stale = () => terminalRef.current || run !== setupRunRef.current;
    let newAudioTrack;
    try {
      const newAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      newAudioTrack = newAudioStream.getAudioTracks()[0];
      if (stale()) { newAudioTrack?.stop(); return; }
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

      if (stale()) { newAudioTrack.stop(); return; }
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
      newAudioTrack?.stop();
      if (!stale()) setPermissionError(parseMediaError(err, language.current).message);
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
        sender.replaceTrack(originalVideoTrackRef.current).catch(()=>setPermissionError('Camera could not resume. Retry the connection.'));
      }
      if (localVideoRef.current && streamRef.current) {
        localVideoRef.current.srcObject = streamRef.current;
      }
    }
    setIsScreenSharing(false);
    sendMediaState(isAudioMutedRef.current,isVideoMutedRef.current,false);
    toast.info('Screen sharing stopped');
  };

  const toggleScreenShare = async () => {
    if (terminalRef.current) return;
    if (!isScreenSharing) {
      const pc = peerConnection.current;
      const sender = pc?.getSenders?.().find(s=>s.track?.kind==='video');
      if (!sender || !navigator.mediaDevices?.getDisplayMedia) return;
      let track;
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({video:true});
        track = stream.getVideoTracks()[0];
        const stale = () => terminalRef.current || peerConnection.current!==pc;
        if (stale() || screenTrackRef.current) { track.stop(); return; }
        screenTrackRef.current = track;
        await sender.replaceTrack(track);
        if (stale()) { track.stop(); return; }
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        track.onended = stopScreenShare;
        setIsScreenSharing(true);
        sendMediaState(isAudioMutedRef.current,false,false);
      } catch {
        if (screenTrackRef.current===track) screenTrackRef.current = null;
        track?.stop();
        toast.info('Screen sharing did not start.');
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

  const [compact,setCompact] = useCallWindow();
  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange',sync);
    return () => document.removeEventListener('fullscreenchange',sync);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await containerRef.current?.requestFullscreen?.();
    } catch { setIsFullscreen(false); }
  };
  const minimize = async () => {
    if (document.fullscreenElement) await toggleFullscreen();
    if (!document.fullscreenElement) setCompact(true);
  };

  // End Call Handler (releases hardware tracks and closes peer connection immediately)
  const handleHangup = () => {
    if (revoked) { onEndCall?.('detached'); return; }
    terminalRef.current = true;
    releaseAllMedia();
    peerConnection.current?.close?.();
    try {
      ws.current?.close?.();
    } catch {
      // Ignore socket close error
    }
    setCallState('ended');
    setSignalIssue('');
    if (onEndCall) {
      onEndCall();
    }
  };

  const remoteShowVideo =
    Boolean(remoteStream) &&
    hasRemoteVideo &&
    !remoteMediaState.videoMuted &&
    !remoteMediaState.videoUnavailable;

  const live = callState === 'connected';
  const retry = !terminalRef.current && ['failed','disconnected','reconnecting'].includes(callState);
  const status = terminalRef.current && signalIssue ? signalIssue : live ? (remoteMediaState.audioMuted ? txt('peerMicMuted') : txt('connected'))
    : callState==='ended' ? 'Ending call… If this stays open, tap End again.'
    : callState==='calling' && isExpert ? 'Waiting for farmer…'
    : callState==='ringing' ? 'Waiting for the other participant…' : txt(callState);
  return (
    <CallSurface root={containerRef} compact={compact}
      data-testid={isExpert ? 'expert-jitsi-meeting' : 'jitsi-meeting-mock'}
      data-connection-status={connectionStatus} data-call-state={callState}>
      {/* Dedicated unmuted remote audio playback element for reliable audio across video & audio-only calls */}
      <audio
        ref={remoteAudioRef}
        data-testid="remote-audio-player"
        autoPlay
        playsInline
        className="sr-only"
      />

      {compact && <div className="ag-mini">
        <button onClick={()=>setCompact(false)} aria-label="Restore consultation">
          <ArrowUpRight/><span>{remoteDisplayName}<small>{signalIssue || (live?formatDuration(callDuration):status)}</small></span>
        </button>
        {!revoked && callType!=='text' && (isScreenSharing
          ? <button aria-label="Stop sharing screen" className="ag-sharing" onClick={stopScreenShare}><Monitor size={19}/></button>
          : <button disabled={changingCamera} aria-label={isVideoMuted?'Enable camera':'Pause camera'} onClick={toggleVideo}>
              {isVideoMuted?<VideoOff size={19}/>:<Video size={19}/>}
            </button>)}
        {!revoked && callType!=='text' && <button aria-label={isAudioMuted?'Unmute':'Mute'} onClick={toggleAudio}>{isAudioMuted?<MicOff/>:<Mic/>}</button>}
        <button className="ag-end" aria-label={revoked?'Close minimized call':'End minimized call'} onClick={handleHangup}><PhoneOff size={20}/></button>
      </div>}
      {signalIssue && (live || remoteShowVideo || isChatOpen) && <div role="status" className="text-center text-sm py-2 bg-amber-100 text-amber-950">
        {signalIssue}
        {lastConnectionError==='ws_max_retries' && <button className="underline ml-3" onClick={()=>setConnectionAttempt(n=>n+1)}>Reconnect</button>}
      </div>}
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

      <header className="ag-head">
        <button onClick={minimize} aria-label="Minimize consultation"><ChevronDown/></button>
        <Leaf size={18}/><strong>{remoteShowVideo?remoteDisplayName:'Dr Agri AI'}</strong>
        <span className="sr-only">Dr Agri AI Direct Call</span>
        <time data-testid="webrtc-call-timer">{formatDuration(callDuration)}</time>
        <button title="Toggle WebRTC Diagnostics Panel" aria-label="Connection details" aria-expanded={showDiagnostics}
          onClick={()=>setShowDiagnostics(v=>!v)}><Activity size={18} color={live?'#8ef1c1':'#fbd391'}/></button>
        {document.fullscreenEnabled && <button onClick={toggleFullscreen} title={isFullscreen?'Exit Fullscreen':'Enter Fullscreen'}>
          {isFullscreen?<Minimize2 size={17}/>:<Maximize2 size={17}/>}
        </button>}
      </header>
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
      <div className="ag-stage" data-video={remoteShowVideo}>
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

        {!remoteShowVideo && <Identity name={remoteDisplayName} status={status} live={live}>
          {!isExpert && callState==='calling' && invitation?.status==='calling' &&
            <InvitationProgress invite={invitation}/>}
          {retry && <button className="ag-retry" onClick={()=>setConnectionAttempt(n=>n+1)}>Retry connection</button>}
        </Identity>}
        <SelfView hidden={isVideoMuted || callType==='text'} draggable={remoteShowVideo}>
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
        </SelfView>

        {/* In-Call Chat Slide-Out Drawer */}
        {isChatOpen && (
          <div className="absolute top-0 right-0 bottom-0 w-80 max-w-[90vw] bg-gray-900/95 backdrop-blur-xl border-l border-white/10 z-30 flex flex-col shadow-2xl">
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

      <div className="ag-controls">
        {!revoked && callType!=='text' && <>
          <button title={isAudioMuted?'Unmute Microphone':'Mute Microphone'} data-off={isAudioMuted} onClick={toggleAudio}>
            {isAudioMuted?<MicOff/>:<Mic/>}<small>{isAudioMuted?'Unmute':'Mute'}</small>
          </button>
          <button title={isVideoMuted?'Turn Camera On':'Turn Camera Off'} data-off={isVideoMuted} onClick={toggleVideo} disabled={changingCamera || isScreenSharing}>
            {isVideoMuted?<VideoOff/>:<Video/>}<small>Camera</small>
          </button>
          <button title="Switch Camera (Front/Back)" onClick={flipCamera} disabled={isVideoMuted || changingCamera || isScreenSharing}>
            <RefreshCw/><small>Flip</small>
          </button>
          {navigator.mediaDevices?.getDisplayMedia && <button title={isScreenSharing?'Stop Screen Sharing':'Share Screen'}
            onClick={toggleScreenShare} disabled={changingCamera || (!isScreenSharing && !streamRef.current?.getVideoTracks?.().length)}><Monitor/><small>{isScreenSharing?'Stop':'Share'}</small></button>}
        </>}
        <button title="In-call chat" aria-expanded={isChatOpen} onClick={()=>{setIsChatOpen(!isChatOpen);setUnreadCount(0);}}>
          <MessageSquare/><small>Chat</small>{!isChatOpen && unreadCount>0 && <b>{unreadCount}</b>}
        </button>
        <button className="ag-end" title={revoked?'Close consultation':'Finish Consultation'} onClick={handleHangup}><PhoneOff/><small>{revoked?'Close':'End'}</small></button>
      </div>
    </CallSurface>
  );
}
export default WebRTCVideoCall;

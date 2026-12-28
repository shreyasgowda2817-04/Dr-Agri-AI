import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {render, screen, fireEvent, act, waitFor, cleanup} from '@testing-library/react';
import React from 'react';
import WebRTCVideoCall from '../components/consultation/WebRTCVideoCall';
import '../i18n';

// Mock react-toastify
vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../services/api', () => ({default:{get:vi.fn()}}));
vi.mock('../utils/authStorage', () => ({readAuthStorage: () => 'test-token'}));
let socket;
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  send = vi.fn();
  close = vi.fn();
  constructor() { socket = this; }
}

beforeEach(() => {
  socket = undefined;
  vi.clearAllMocks();
  vi.stubGlobal('WebSocket', FakeSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WebRTCVideoCall Component', () => {

  it('renders the call room without any third-party login prompts', () => {
    render(
      <WebRTCVideoCall
        roomName="dragriai-room-101"
        callType="video"
        currentUser={{ id: 'farmer-1', name: 'Farmer Ramesh', role: 'farmer' }}
        peerName="Dr. Swaminathan"
        onEndCall={vi.fn()}
        isExpert={false}
      />
    );

    // Should display direct call badge
    expect(screen.getByText(/Dr Agri AI Direct Call/i)).toBeTruthy();

    // Should display peer's name
    expect(screen.getByText('Dr. Swaminathan')).toBeTruthy();

    // Should NOT display any moderator or login prompt
    expect(screen.queryByText(/Log in/i)).toBeNull();
    expect(screen.queryByText(/Moderator/i)).toBeNull();
  });

  it('allows user to toggle microphone and camera controls', () => {
    render(
      <WebRTCVideoCall
        roomName="dragriai-room-101"
        callType="video"
        currentUser={{ id: 'farmer-1', name: 'Farmer Ramesh', role: 'farmer' }}
        peerName="Dr. Swaminathan"
        onEndCall={vi.fn()}
        isExpert={false}
      />
    );

    const muteBtn = screen.getByTitle(/Mute Microphone|Unmute Microphone/i);
    expect(muteBtn).toBeTruthy();
    fireEvent.click(muteBtn);

    const videoBtn = screen.getByTitle(/Turn Camera Off|Turn Camera On/i);
    expect(videoBtn).toBeTruthy();
    fireEvent.click(videoBtn);
  });

  it('authenticates before chat and marks messages only after relay acknowledgement', async () => {
    render(<WebRTCVideoCall roomName="room-1" callType="text" currentUser={{id:'farmer-1',name:'Farmer',role:'farmer'}} onEndCall={vi.fn()} />);
    act(() => socket.onopen());
    expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({type:'authenticate',token:'test-token'});
    const input = screen.getByPlaceholderText(/Type a message/i);
    fireEvent.change(input,{target:{value:'Please inspect my crop'}});
    const send = screen.getByRole('button',{name:/send message/i});
    expect(send.disabled).toBe(true);
    await act(async () => socket.onmessage({data:JSON.stringify({type:'authenticated',status:'accepted',peer_count:2})}));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(screen.getByText('Please inspect my crop')).toBeTruthy();
    const msg = JSON.parse(socket.send.mock.calls.at(-1)[0]).message;
    await act(async () => socket.onmessage({data:JSON.stringify({type:'chat_ack',id:msg.id,relayed:false})}));
    expect(screen.getByText(/Not relayed/)).toBeTruthy();
  });

  it('triggers onEndCall callback when user ends consultation', () => {
    const endCallMock = vi.fn();
    render(
      <WebRTCVideoCall
        roomName="dragriai-room-101"
        callType="video"
        currentUser={{ id: 'farmer-1', name: 'Farmer Ramesh', role: 'farmer' }}
        peerName="Dr. Swaminathan"
        onEndCall={endCallMock}
        isExpert={false}
      />
    );

    const endBtn = screen.getByTitle(/Finish Consultation/i);
    fireEvent.click(endBtn);

    expect(endCallMock).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 16.4 WebRTC Audio, Video & Signaling Reliability', () => {
  it('merges audio and video tracks cleanly without dropping audio when streams array is empty', async () => {
    const { mergeTrackIntoStream, extractAudioOnlyStream } = await import('../components/consultation/webrtcHelpers');
    const audioTrack = { id: 'a1', kind: 'audio', readyState: 'live', enabled: true };
    const videoTrack = { id: 'v1', kind: 'video', readyState: 'live', enabled: true };
    const afterAudio = mergeTrackIntoStream(null, audioTrack);
    const afterBoth = mergeTrackIntoStream(afterAudio, videoTrack);
    expect(afterBoth.getAudioTracks()).toHaveLength(1);
    expect(afterBoth.getVideoTracks()).toHaveLength(1);
    const audioOnly = extractAudioOnlyStream(afterBoth);
    expect(audioOnly.getAudioTracks()).toHaveLength(1);
    expect(audioOnly.getVideoTracks()).toHaveLength(0);
  });

  it('keeps timer at 00:00 before media connects, completes SDP/ICE handshake, binds remote audio independently, and stops tracks on hangup', async () => {
    const { default: api } = await import('../services/api');
    api.get.mockImplementation(async (url) => {
      if (url === '/consultations/ice-servers') {
        return { data: { iceServers: [{ urls: 'turn:relay.example.invalid:3478' }], turnConfigured: true, credentialMode: 'ephemeral_hmac' } };
      }
      return { data: { status: 'accepted' } };
    });

    const audioTrack = { id: 'local-a1', kind: 'audio', readyState: 'live', enabled: true, stop: vi.fn() };
    const videoTrack = { id: 'local-v1', kind: 'video', readyState: 'live', enabled: true, stop: vi.fn() };
    const fakeLocalStream = {
      getTracks: () => [audioTrack, videoTrack],
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [videoTrack],
    };
    const getUserMediaMock = vi.fn().mockResolvedValue(fakeLocalStream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: getUserMediaMock } });

    const createdPCs = [];
    class FakePeerConnection {
      constructor(cfg) {
        this.cfg = cfg;
        this.signalingState = 'stable';
        this.connectionState = 'new';
        this.iceConnectionState = 'new';
        this.remoteDescription = null;
        this.currentRemoteDescription = null;
        this.addedCandidates = [];
        this.getConfiguration = () => ({ iceTransportPolicy: 'all' });
        this.setConfiguration = vi.fn();
        this.senders = [{ track: audioTrack }, { track: videoTrack }];
        this.addTrack = vi.fn();
        this.addTransceiver = vi.fn();
        this.getSenders = () => this.senders;
        this.getTransceivers = () => [];
        this.createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0-offer' });
        this.createAnswer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'v=0-answer' });
        this.setLocalDescription = vi.fn().mockImplementation(async (desc) => {
          this.localDescription = desc;
        });
        this.setRemoteDescription = vi.fn().mockImplementation(async (desc) => {
          this.remoteDescription = desc;
          this.currentRemoteDescription = desc;
          if (desc.type === 'answer') this.signalingState = 'stable';
        });
        this.addIceCandidate = vi.fn().mockImplementation(async (c) => {
          this.addedCandidates.push(c);
        });
        this.getStats = vi.fn().mockResolvedValue(new Map());
        this.close = vi.fn();
        createdPCs.push(this);
      }
    }
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);

    const endMock = vi.fn();
    render(
      <WebRTCVideoCall
        roomName="room-handshake"
        callId="call-1"
        callType="video"
        currentUser={{ id: 'farmer-1', name: 'Farmer', role: 'farmer' }}
        peerName="Dr. Rao"
        onEndCall={endMock}
        isExpert={false}
      />
    );

    // Wait for async ICE config fetch, local media setup, PeerConnection, and WebSocket creation
    await waitFor(() => {
      expect(createdPCs).toHaveLength(1);
      expect(socket).toBeTruthy();
    });
    const pc = createdPCs[0];
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Timer MUST remain 00:00 while only signaling authenticated (not yet media-connected)
    act(() => socket.onopen());
    await act(async () => {
      socket.onmessage({ data: JSON.stringify({ type: 'authenticated', status: 'accepted', peer_count: 2, peer_present: true }) });
    });
    expect(screen.getByTestId('webrtc-call-timer').textContent).toContain('00:00');
    expect(screen.getByTestId('jitsi-meeting-mock').getAttribute('data-connection-status')).not.toBe('connected');

    // Buffered ICE candidate arriving BEFORE answer sets remoteDescription must queue, not fail
    await act(async () => {
      socket.onmessage({ data: JSON.stringify({ type: 'ice_candidate', candidate: { candidate: 'cand-1', sdpMid: '0', sdpMLineIndex: 0 } }) });
    });
    expect(pc.addedCandidates).toHaveLength(0);

    // Deliver SDP answer -> queued ICE candidate flushes cleanly
    await act(async () => {
      pc.signalingState = 'have-local-offer';
      socket.onmessage({ data: JSON.stringify({ type: 'answer', sdp: { type: 'answer', sdp: 'v=0-ans' } }) });
    });
    await waitFor(() => {
      expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'v=0-ans' });
      expect(pc.addedCandidates).toHaveLength(1);
    });

    // Receive remote audio track and remote video track cleanly
    const remoteAudioTrack = { id: 'rem-a1', kind: 'audio', readyState: 'live', muted: false };
    const remoteVideoTrack = { id: 'rem-v1', kind: 'video', readyState: 'live', muted: false };
    await act(async () => {
      pc.ontrack({ track: remoteAudioTrack, streams: [] });
      pc.ontrack({ track: remoteVideoTrack, streams: [] });
      pc.connectionState = 'connected';
      pc.onconnectionstatechange();
    });
    expect(screen.getByTestId('jitsi-meeting-mock').getAttribute('data-connection-status')).toBe('connected');

    const readyCount = () => socket.send.mock.calls.filter(([frame]) => frame.includes('"media_ready"')).length;
    expect(readyCount()).toBe(1);
    act(() => socket.onmessage({data: JSON.stringify({type: 'peer_media_ready', role: 'expert'})}));
    expect(readyCount()).toBe(1);

    // Verify dedicated audio element stays UNMUTED even when local user mutes their own mic
    const remoteAudioEl = screen.getByTestId('remote-audio-player');
    expect(remoteAudioEl.muted).toBe(false);
    fireEvent.click(screen.getByTitle(/Mute Microphone/i));
    expect(audioTrack.enabled).toBe(false);
    expect(remoteAudioEl.muted).toBe(false);

    // Verify diagnostics drawer renders real RTCPeerConnection/candidate metrics
    fireEvent.click(screen.getByTitle(/Toggle WebRTC Diagnostics Panel/i));
    expect(screen.getByTestId('webrtc-diagnostics-panel')).toBeTruthy();

    act(() => {
      pc.connectionState = 'failed';
      pc.iceConnectionState = 'failed';
      pc.oniceconnectionstatechange();
      pc.onconnectionstatechange();
    });
    expect(screen.getByTestId('jitsi-meeting-mock').getAttribute('data-call-state')).toBe('reconnecting');
    expect(pc.setConfiguration).toHaveBeenCalledTimes(1);
    expect(pc.setConfiguration).toHaveBeenCalledWith({ iceTransportPolicy: 'relay' });

    // Verify hangup releases tracks and closes PeerConnection cleanly
    fireEvent.click(screen.getByTitle(/Finish Consultation/i));
    expect(audioTrack.stop).toHaveBeenCalled();
    expect(videoTrack.stop).toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalled();
    expect(endMock).toHaveBeenCalledTimes(1);
  });

  it('displays localized permission instructions in Kannada and switches mobile camera without dropping audio', async () => {
    const { parseMediaError } = await import('../components/consultation/webrtcHelpers');
    const knErr = parseMediaError({ name: 'NotAllowedError' }, 'kn-IN');
    const hiErr = parseMediaError({ name: 'NotAllowedError' }, 'hi');
    expect(knErr.message).toMatch(/ಮೈಕ್ರೋಫೋನ್/);
    expect(hiErr.message).toMatch(/माइक्रोफ़ोन/);

    const audioTrack = { id: 'a1', kind: 'audio', readyState: 'live', enabled: true, stop: vi.fn() };
    const frontCam = { id: 'v-front', kind: 'video', readyState: 'live', enabled: true, stop: vi.fn() };
    const backCam = { id: 'v-back', kind: 'video', readyState: 'live', enabled: true, stop: vi.fn() };

    const getUserMediaMock = vi.fn()
      .mockResolvedValueOnce({
        getTracks: () => [audioTrack, frontCam],
        getAudioTracks: () => [audioTrack],
        getVideoTracks: () => [frontCam],
      })
      .mockResolvedValueOnce({
        getTracks: () => [backCam],
        getAudioTracks: () => [],
        getVideoTracks: () => [backCam],
      });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: getUserMediaMock } });

    const replaceTrackMock = vi.fn().mockResolvedValue(undefined);
    class FlipFakePC {
      constructor() {
        this.signalingState = 'stable';
        this.senders = [{ track: audioTrack }, { track: frontCam, replaceTrack: replaceTrackMock }];
      }
      addTrack() {}
      addTransceiver() {}
      getSenders() { return this.senders; }
      getTransceivers() { return []; }
      close() {}
    }
    vi.stubGlobal('RTCPeerConnection', FlipFakePC);

    render(
      <WebRTCVideoCall
        roomName="room-flip"
        callType="video"
        currentUser={{ id: 'farmer-1', name: 'Farmer', role: 'farmer' }}
        onEndCall={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(getUserMediaMock).toHaveBeenCalledTimes(1);
      expect(socket).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTitle(/Switch Camera/i));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Front video stopped cleanly, audio stayed completely intact, back cam replaced video sender track
    expect(frontCam.stop).toHaveBeenCalled();
    expect(audioTrack.stop).not.toHaveBeenCalled();
    expect(replaceTrackMock).toHaveBeenCalledWith(backCam);
  });

  it('extracts TURN relay diagnostics, adapts bitrate on poor networks, and recovers from browser autoplay block', async () => {
    const { extractPeerDiagnostics, adaptVideoSenderBitrate, computeElapsedSeconds } = await import(
      '../components/consultation/webrtcHelpers'
    );

    const elapsed = computeElapsedSeconds('2026-12-27T10:00:00Z', null, Date.parse('2026-12-27T10:01:25Z'));
    expect(elapsed).toBe(85);

    const setParameters = vi.fn().mockResolvedValue(undefined);
    const fakePc = {
      getStats: vi.fn().mockResolvedValue(
        new Map([
          ['out-a', { type: 'outbound-rtp', kind: 'audio', packetsSent: 120 }],
          ['in-a', { type: 'inbound-rtp', kind: 'audio', packetsReceived: 90, packetsLost: 10 }],
          ['pair-1', { id: 'pair-1', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'lc', remoteCandidateId: 'rc', currentRoundTripTime: 0.65 }],
          ['lc', { id: 'lc', type: 'local-candidate', candidateType: 'relay' }],
          ['rc', { id: 'rc', type: 'remote-candidate', candidateType: 'srflx' }],
        ])
      ),
      getSenders: () => [{ track: { kind: 'video' }, getParameters: () => ({ encodings: [{}] }), setParameters }],
    };

    const diag = await extractPeerDiagnostics(fakePc);
    expect(diag.audioPacketsSent).toBe(120);
    expect(diag.audioPacketsReceived).toBe(90);
    expect(diag.rttMs).toBe(650);
    expect(diag.packetLossPct).toBe(10);
    expect(diag.usingTurnRelay).toBe(true);
    expect(diag.networkQuality).toBe('poor');

    await adaptVideoSenderBitrate(fakePc, diag.networkQuality);
    expect(setParameters).toHaveBeenCalledWith(expect.objectContaining({ encodings: [{ maxBitrate: 120000 }] }));
  });
});

it('upgrades a muted voice call and keeps the active camera if switching fails', async () => {
  const audio = {id:'audio', kind:'audio', enabled:true, stop:vi.fn()};
  const video = {id:'camera', kind:'video', enabled:true, stop:vi.fn()};
  const media = vi.fn()
    .mockResolvedValueOnce({getTracks:()=>[audio],getAudioTracks:()=>[audio],getVideoTracks:()=>[]})
    .mockResolvedValueOnce({getTracks:()=>[video],getVideoTracks:()=>[video]})
    .mockRejectedValueOnce({name:'NotAllowedError'});
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:media}});
  const slot = {direction:'recvonly', receiver:{track:{kind:'video'}}, sender:{replaceTrack:vi.fn()}};
  vi.stubGlobal('RTCPeerConnection',class {
    addTrack() {}
    addTransceiver() {}
    getTransceivers(){return [slot];}
    close() {}
  });
  render(<WebRTCVideoCall roomName="upgrade" callType="audio" onEndCall={vi.fn()}/>);
  await waitFor(()=>expect(socket).toBeTruthy());
  expect(media.mock.calls[0][0].video).toBe(false);
  fireEvent.click(screen.getByTitle(/Mute Microphone/i));
  fireEvent.click(screen.getByTitle('Turn Camera On'));
  await screen.findByTitle('Turn Camera Off');
  expect(slot.direction).toBe('sendrecv');
  expect(slot.sender.replaceTrack).toHaveBeenCalledWith(video);
  await act(async()=>fireEvent.click(screen.getByTitle(/Switch Camera/)));
  expect(media).toHaveBeenCalledTimes(3);
  expect(video.stop).not.toHaveBeenCalled();
  expect(audio.stop).not.toHaveBeenCalled();
  expect(audio.enabled).toBe(false);
});

it('detects silent signaling loss and reconnects once when the network returns', async () => {
  vi.useFakeTimers();
  try {
    render(<WebRTCVideoCall roomName="heartbeat" callType="text" onEndCall={vi.fn()}/>);
    const first = socket;
    act(() => first.onmessage({data:JSON.stringify({type:'authenticated',status:'accepted',peer_count:2})}));
    act(() => vi.advanceTimersByTime(15000));
    expect(first.send).toHaveBeenCalledWith('ping');
    act(() => first.onmessage({data:'pong'}));
    act(() => vi.advanceTimersByTime(15000));
    expect(first.close).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(15000));
    expect(first.close).toHaveBeenCalledTimes(1);
    act(() => first.onclose({code:1006}));
    act(() => window.dispatchEvent(new Event('online')));
    expect(socket).not.toBe(first);
    const second = socket;
    act(() => vi.advanceTimersByTime(2000));
    expect(socket).toBe(second);
  } finally { vi.useRealTimers(); }
});

it('closes a replaced session locally without ending the replacement call',()=>{
  const end = vi.fn();
  render(<WebRTCVideoCall roomName="replaced" callType="text" onEndCall={end}/>);
  act(()=>socket.onclose({code:4409}));
  expect(screen.getByText(/Call opened elsewhere/)).toBeTruthy();
  expect(screen.queryByText('Retry connection')).toBeNull();
  fireEvent.click(screen.getByTitle('Close consultation'));
  expect(end).toHaveBeenCalledWith('detached');
});

it('shows the actual accepting expert instead of the previous invitation',()=>{
  render(<WebRTCVideoCall roomName="handover" callType="text" peerName="First expert"
    initialInvite={{invited_expert_id:'one',queue_total:2}} directory={[{id:'one',name:'First expert'}]}/>);
  expect(screen.getByText('First expert')).toBeTruthy();
  act(()=>socket.onmessage({data:JSON.stringify({type:'authenticated',status:'calling'})}));
  act(()=>socket.onmessage({data:JSON.stringify({type:'call_accepted',expert_name:'Second expert'})}));
  expect(screen.getByText('Second expert')).toBeTruthy();
  expect(screen.queryByText('First expert')).toBeNull();
});

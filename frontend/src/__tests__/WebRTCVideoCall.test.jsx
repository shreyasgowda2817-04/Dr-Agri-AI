import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {render, screen, fireEvent, act} from '@testing-library/react';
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

describe('WebRTCVideoCall Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("WebSocket", FakeSocket);
  });

  afterEach(() => vi.unstubAllGlobals());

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

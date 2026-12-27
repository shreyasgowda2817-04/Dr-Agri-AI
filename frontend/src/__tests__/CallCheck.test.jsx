import React from 'react';
import { vi, expect, it, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import CallCheck, { checkRelay } from '../components/consultation/CallCheck';
import { extractPeerDiagnostics, adaptVideoSenderBitrate } from '../components/consultation/webrtcHelpers';
import api from '../services/api';
import '../i18n';

vi.mock('../services/api', () => ({default:{get:vi.fn()}}));
afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks();});

it('checks relay allocation without asking for media or starting a consultation', async () => {
  const gum = vi.fn();
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:gum}});
  api.get.mockResolvedValue({data:{iceServers:[{urls:'stun:example.invalid'}]}});
  render(<CallCheck/>);
  expect(api.get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Check devices & network'));
  await screen.findByText(/No relay configured/);
  expect(gum).not.toHaveBeenCalled();
});

it('requires an actual relay candidate and closes the probe', async () => {
  api.get.mockResolvedValue({data:{iceServers:[{urls:'turn:example.invalid'}]}});
  const close = vi.fn();
  vi.stubGlobal('RTCPeerConnection',class {
    constructor(config) {expect(config.iceTransportPolicy).toBe('relay');}
    createDataChannel() {}
    async createOffer() {return {};}
    async setLocalDescription() {
      this.onicecandidate({candidate:{type:'host'}});
      this.onicecandidate({candidate:{type:'relay'}});
    }
    close = close;
  });
  expect(await checkRelay(new AbortController().signal)).toMatch(/Relay reached/);
  expect(close).toHaveBeenCalledTimes(1);
});

it('stops a late camera stream after closing the preview', async () => {
  api.get.mockResolvedValue({data:{}});
  let resolve;
  const stop = vi.fn();
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:() => new Promise(r=>{resolve=r;})}});
  render(<CallCheck/>);
  fireEvent.click(screen.getByText('Check devices & network'));
  fireEvent.click(screen.getByText('Test camera'));
  fireEvent.click(screen.getByLabelText('Close device check'));
  resolve({getTracks:()=>[{stop}]});
  await waitFor(()=>expect(stop).toHaveBeenCalledTimes(1));
});

it('does not report good quality or increase bitrate without samples', async () => {
  const pc = {getStats: async()=>new Map(), getSenders:vi.fn()};
  const stats = await extractPeerDiagnostics(pc);
  expect(stats.networkQuality).toBe('unknown');
  await adaptVideoSenderBitrate(pc, stats.networkQuality);
  expect(pc.getSenders).not.toHaveBeenCalled();
});

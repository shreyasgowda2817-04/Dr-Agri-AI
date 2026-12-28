import React, {useEffect,useState} from 'react';
import {it, expect, vi, afterEach} from 'vitest';
import {render, screen, fireEvent, cleanup} from '@testing-library/react';
import {MemoryRouter, Routes, Route, Link} from 'react-router-dom';
import {ConsultationOutlet, useCallWindow, useConversationCovered} from '../components/consultation/ConsultationOutlet';
import CallAlerts from '../components/consultation/CallAlerts';
import {enableBrowserPushNotifications} from '../services/pushService';
vi.mock('../services/pushService',()=>({enableBrowserPushNotifications:vi.fn()}));
afterEach(cleanup);

function Room({onStop}) {
  const [compact,setCompact] = useCallWindow();
  const covered = useConversationCovered();
  useEffect(()=>onStop,[onStop]);
  return <><video data-testid="media"/><span>{covered?'Covered':'Reading'}</span>
    <button onClick={()=>setCompact(!compact)}>{compact?'Restore':'Minimize'}</button>
    <Link to="/farm">Farm</Link></>;
}

function Demo({onStop}) {
  const [id,setId] = useState('a');
  return <MemoryRouter initialEntries={['/consult']}>
    <Routes><Route element={<ConsultationOutlet user={{id,role:'FARMER'}}/>}>
      <Route path="/consult" element={<Room onStop={onStop}/>}/>
      <Route path="/farm" element={<button onClick={()=>setId('b')}>Switch user</button>}/>
    </Route></Routes>
  </MemoryRouter>;
}

it('retains a single consultation during navigation and releases it on account switch', async ()=>{
  const stop = vi.fn();
  render(<Demo onStop={stop}/>);
  const video = screen.getByTestId('media');
  expect(screen.getByText('Covered')).toBeTruthy();
  fireEvent.click(screen.getByText('Minimize'));
  expect(screen.getByText('Reading')).toBeTruthy();
  fireEvent.click(screen.getByText('Farm'));
  await screen.findByText('Switch user');
  expect(screen.getByText('Covered')).toBeTruthy();
  fireEvent.click(screen.getByText('Restore'));
  await screen.findByText('Minimize');
  expect(screen.getByTestId('media')).toBe(video);
  expect(stop).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Farm'));
  fireEvent.click(await screen.findByText('Switch user'));
  expect(screen.queryByTestId('media')).toBeNull();
  expect(stop).toHaveBeenCalledTimes(1);
});

it('requires an explicit push opt-in and shows a foreground-only result',async()=>{
  enableBrowserPushNotifications.mockResolvedValue({ok:true,foregroundOnly:true,message:'Foreground only'});
  render(<CallAlerts/>);
  expect(enableBrowserPushNotifications).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Enable browser notifications'));
  expect(await screen.findByText('Foreground only')).toBeTruthy();
});

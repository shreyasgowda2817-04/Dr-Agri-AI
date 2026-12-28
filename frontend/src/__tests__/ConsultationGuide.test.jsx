import {it,expect,vi,afterEach} from 'vitest';
import {render, screen, cleanup, act} from '@testing-library/react';
import {rankDirectory, InvitationProgress} from '../components/consultation/ConsultationGuide';
afterEach(()=>{cleanup();vi.useRealTimers();});

it('matches whole words in supported languages and keeps language a hard filter',()=>{
  const expert={is_available:true,language_keys:['kannada'],match_groups:{rice:['rice','paddy','ಭತ್ತ','धान']}};
  const other={...expert,match_groups:{}};
  expect(rankDirectory([other,expert],'kannada','ಭತ್ತ')[0].expert).toBe(expert);
  expect(rankDirectory([expert],'hindi','धान')).toHaveLength(0);
  expect(rankDirectory([expert],'all','price')[0].matches).toHaveLength(0);
});

it('uses server time and never advances an invitation without confirmation',()=>{
  vi.useFakeTimers();
  const invite={queue_position:2,queue_total:3,invite_seconds:30,receivedAt:Date.now(),
    server_time:'2027-02-02T10:00:00Z',invitation_expires_at:'2027-02-02T10:00:09Z'};
  render(<InvitationProgress invite={invite}/>);
  expect(screen.getByText(/up to 39s/)).toBeTruthy();
  act(()=>vi.advanceTimersByTime(10000));
  expect(screen.getByText(/Checking invitation/)).toBeTruthy();
  expect(screen.getByText('Expert 2 of 3')).toBeTruthy();
});

import {it,expect,vi,afterEach} from 'vitest';
import {render,fireEvent,screen,cleanup,waitFor} from '@testing-library/react';
import {PlanActions,FollowUps} from '../components/consultation/Recovery';
import api from '../services/api';
vi.mock('../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
vi.mock('../components/consultation/treatmentPdf',()=>({
  reportDate:value=>value, downloadPlan:vi.fn().mockRejectedValue(new Error('offline'))
}));
const plan={call_id:'case1',expert_name:'Expert A',diagnosis:'Leaf spots'};
afterEach(()=>{cleanup();vi.clearAllMocks();});

it('requires consent again after edits and retries an unconfirmed write with the same ID',async()=>{
  api.get.mockResolvedValueOnce({data:[{id:'select1',crop_name:'Ragi',disease_name:'Blast'}]});
  api.post.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async(_,data)=>({
    data:{progress:[{id:data.request_id,condition:data.condition}]}
  }));
  const refresh=vi.fn();
  render(<PlanActions plan={plan} supplies={[]} refresh={refresh}/>);
  fireEvent.click(screen.getByText('Update recovery'));
  expect(api.get).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Crop condition'),{target:{value:'improving'}});
  fireEvent.click(screen.getByText('Select a recent scan'));
  fireEvent.change(await screen.findByLabelText('Select scan'),{target:{value:'select1'}});
  const share=screen.getByText('Share update');
  expect(share.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(screen.getByLabelText('Recovery notes'),{target:{value:'New leaves'}});
  expect(share.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(share);
  await screen.findByText(/Update not confirmed/);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(share);
  await screen.findByText('Recovery timeline (1)');
  expect(api.post.mock.calls[0][1]).toEqual(api.post.mock.calls[1][1]);
  expect(api.post.mock.calls[0][1]).toMatchObject({scan_id:'select1',share_with_expert:true,photo:null});
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('reports PDF failures',async()=>{
  render(<PlanActions plan={plan} supplies={[]} />);
  fireEvent.click(screen.getByText('Download PDF'));
  expect(await screen.findByRole('alert')).toBeTruthy();
});

it('acknowledges only the displayed version and reloads follow-ups',async()=>{
  const active={...plan,progress:[{id:'one',condition:'improving'}],needs_review:true};
  api.get.mockResolvedValueOnce({data:[active]}).mockResolvedValueOnce({data:[{...active,needs_review:false,reviewed_at:'today'}]});
  api.post.mockResolvedValueOnce({data:{reviewed:true}});
  render(<FollowUps/>);
  fireEvent.click(await screen.findByText('Mark updates reviewed'));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/consultations/expert/follow-ups/case1/reviewed',null,{params:{version:1}}));
  await screen.findByText('No follow-ups in this view.');
  fireEvent.click(screen.getByText('All follow-ups'));
  expect(screen.getByText('Reviewed today')).toBeTruthy();
});

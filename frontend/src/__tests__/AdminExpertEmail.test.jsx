import React from 'react';
import {it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import Admin from '../pages/Admin';
import api from '../services/api';

vi.mock('react-redux',()=>({useSelector: fn => fn({auth:{user:{role:'SUPER_ADMIN',id:'admin'}}})}));
vi.mock('../services/api',()=>({default:{get:vi.fn(),put:vi.fn()}}));
vi.mock('../components/chat/AssistantManagement',()=>({default:()=>null}));
vi.mock('../components/ui/ConfirmModal',()=>({default:()=>null}));
vi.mock('../pages/CMS',()=>({default:()=>null}));
vi.mock('../components/admin/AdminAdsManagement',()=>({default:()=>null}));
vi.mock('../components/admin/AdminOverviewModule',()=>({default:()=>null}));
vi.mock('../components/admin/AdminCatalogAndOpsModule',()=>({default:()=>null}));
vi.mock('../components/admin/AdminGovernanceModule',()=>({default:()=>null}));
vi.mock('../components/admin/AdminOperationsModules',()=>({default:()=>null}));
vi.mock('../components/admin/AdminDeliverySuite',()=>({default:()=>null}));
vi.mock('../components/admin/AdminMarketplaceGovModule',()=>({default:()=>null}));

it('keeps edits after an email conflict and saves with the original address', async () => {
  const expert = {id:'ex1', name:'Test Expert', email:'original@example.org',lang:'English',price:0};
  api.get.mockImplementation(async url => ({data:url === '/admin/experts' ? [expert] : []}));
  api.put.mockRejectedValueOnce({response:{status:409,data:{detail:'This email is already in use by another account.'}}})
    .mockResolvedValueOnce({data:{...expert,name:'Changed name'}});
  render(<MemoryRouter initialEntries={['/admin/experts']}><Admin defaultTab="experts"/></MemoryRouter>);
  fireEvent.click(await screen.findByTitle('Edit Expert'));
  fireEvent.change(screen.getByDisplayValue('Test Expert'),{target:{value:'Changed name'}});
  fireEvent.change(screen.getByLabelText('Email Address'),{target:{value:'taken@example.org'}});
  fireEvent.click(screen.getByText('Save Changes'));
  await screen.findByText(/Another account already uses this email/);
  fireEvent.click(screen.getByText('Keep original email'));
  expect(screen.getByDisplayValue('Changed name')).toBeTruthy();
  fireEvent.click(screen.getByText('Save Changes'));
  await waitFor(()=>expect(api.put).toHaveBeenLastCalledWith('/admin/users/ex1',
    {email:'original@example.org',name:'Changed name',languages:'English'}));
  await waitFor(()=>expect(screen.queryByText('Save Changes')).toBeNull());
});

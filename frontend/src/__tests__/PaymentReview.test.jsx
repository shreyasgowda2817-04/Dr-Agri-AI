import { renderHook, act } from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import useCheckoutReview from '../hooks/useCheckoutReview';
import api from '../services/api';
vi.mock('../services/api',()=>({default:{get:vi.fn()}}));
it('retains an uncertain payment across refresh and only confirms the matching order', async()=>{
 const paid=vi.fn(), failed=vi.fn();
 const useReview = owner=>useCheckoutReview(owner,[{id:'a',quantity:1}],paid,failed);
 const first=renderHook(()=>useReview('one'));
 act(()=>first.result.current.remember('ABC'));
 first.unmount();
 expect(renderHook(()=>useReview('two')).result.current.reference).toBeFalsy();
 const {result}=renderHook(()=>useReview('one'));
 for(const order of [{order_ref:'ABC',payment_status:'pending'},{order_ref:'other',payment_status:'paid'},{}]){
  api.get.mockResolvedValueOnce({data:order});
  await act(()=>result.current.check());
  expect(result.current.reference).toBe('ABC');
  expect(paid).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
 }
 api.get.mockResolvedValueOnce({data:{order_ref:'ABC',payment_status:'paid'}});
 await act(()=>result.current.check());
 expect(paid).toHaveBeenCalledWith('ABC');
 expect(result.current.reference).toBeNull();
});

import { expect,it } from 'vitest';
import {entryAmount,followUpHistory,voiceSummary} from '../components/chat/mitraRecords';
const t = value => value.split('|')[0];
it('only retains the previous topic for a date follow-up',()=>{
  const messages = [{intent:'tasks',rows:[{title:'private'}]}];
  expect(followUpHistory(messages,'ನಾಳೆ?',[])).toEqual([{role:'user',content:'tasks'}]);
  expect(followUpHistory(messages,'Weather',[])).toEqual([]);
});
it('reads authorized results without disclosing order IDs or uncertain diagnoses',()=>{
  const data = {state:'ready',intent:'orders',rows:[{order_ref:'secret',delivery_status:'In transit'}]};
  expect(voiceSummary(data,t)).toBe('Order status. In transit');
  expect(voiceSummary({...data,needs_permission:true},t)).not.toContain('In transit');
  expect(voiceSummary({state:'ready',intent:'history',rows:[{crop_name:'Rice',is_uncertain:true,disease_name:'guess'}]},t)).not.toContain('guess');
});
it('handles rupee grouping, local numerals and ambiguous speech',()=>{
  expect(entryAmount('₹१,२००')).toBe('1200');
  expect(entryAmount('₹೫೦೦ ಖರ್ಚು')).toBe('500');
  for(const q of ['₹2,00','2 bags ₹300','-500','2 thousand']) expect(entryAmount(q)).toBe('');
});

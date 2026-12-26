import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpHistory, voiceSummary } from '../src/components/chat/mitraRecords.js';

test('personal plan follow-up forwards only topic not records', () => {
  const prior = [{intent:'personal_plan', params:{personal:{crop:{crop_name:'Sensitive crop'}}},text:'private'}];
  assert.deepEqual(followUpHistory(prior, 'what about tomorrow?', []), [{role:'user',content:'my crop plan'}]);
  assert.deepEqual(followUpHistory(prior, 'what next?', []), [{role:'user',content:'my crop plan'}]);
});
test('no arbitrary follow-up rewrite or retry on error', () => {
  const fallback = [{role:'user',content:'unrelated'}];
  assert.equal(followUpHistory([{intent:'personal_plan'}], 'delete my crops', fallback), fallback);
  assert.equal(followUpHistory([{intent:'personal_plan', error:true}], 'tomorrow', fallback), fallback);
});
test('voice plan requests review without reading personal fields', () => {
  const result = voiceSummary({params:{plan:{id:'test'},personal:{crop:{name:'private'}}}}, s=>s.split('|')[0]);
  assert.match(result, /review in chat/);
  assert.match(result, /No tasks have been saved/);
  assert.doesNotMatch(result, /private/);
});

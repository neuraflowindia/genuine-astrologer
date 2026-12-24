// rc.3: what a chosen way of talking costs (docs/format-3-payments.md, "A fee for each way").
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feesValid,wayFee,feeBeforeChoice} from '../browser/booking/format-3-fees.mjs';
import {RequestError} from '../browser/transport.mjs';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/ways-to-talk/way-fees.json',import.meta.url),'utf8'));
const WAYS=['chat','phone','google_meet'],FEES={chat:150000,google_meet:210000};
const FIXED={kind:'fixed',amount_paise:60000,maximum_questions:1};
/** A read's service, as the public read sends it. */
const service=({pricing=FIXED,meetings,fees}={},closed=[])=>({id:'asha-first',pricing,
 ...(meetings?{meetings:meetings.map(kind=>({kind,bookable:!closed.includes(kind)}))}:{}),...(fees?{fees}:{})});
/** The promise of the same service. */
const promise=({pricing=FIXED,meetings,fees}={})=>({provider_id:'asha',service_id:'asha-first',payment:'online',
 amount_paise:pricing.amount_paise,maximum_questions:pricing.maximum_questions,pricing_kind:pricing.kind,duration_minutes:45,
 cancellation:{rule:'talk',hours:null},...(meetings?{meetings}:{}),...(fees?{fees}:{})});
const refused=(call,code)=>assert.throws(call,error=>error instanceof RequestError && error.code===code);

test('every shared case, from the read and from the promise',()=>{
 for(const item of cases)for(const source of [service(item.service),promise(item.service)]){
  const ask=()=>wayFee(source,item.way ?? undefined,item.questions);
  if(item.amount===null)refused(ask,'invalid_request');else assert.equal(ask(),item.amount,item.name);
 }
});

test('a way must be chosen where there is a choice, and be one the service offers',()=>{
 const several=service({meetings:WAYS,fees:FEES});
 for(const way of [undefined,null,'in_person','toString',1])refused(()=>wayFee(several,way),'invalid_request');
 assert.equal(wayFee(service({meetings:['phone'],fees:{phone:45000}})),45000);
 assert.equal(wayFee(service()),60000);
 refused(()=>wayFee(service(),'phone'),'invalid_request');
 for(const questions of [0,-1,1.5,'1',null])refused(()=>wayFee(several,'chat',questions),'invalid_request');
});

test('before a way is chosen: the lowest fee, and "from" only when they differ',()=>{
 const shown=(source,amount_paise,from)=>{const answer=feeBeforeChoice(source);assert.deepEqual(answer,{amount_paise,from});assert.ok(Object.isFrozen(answer));};
 shown(service(),60000,false);
 shown(service({meetings:WAYS}),60000,false);
 shown(service({meetings:WAYS,fees:FEES}),60000,true);
 shown(promise({meetings:WAYS,fees:FEES}),60000,true);
 shown(service({meetings:['chat','phone'],fees:{chat:150000,phone:150000}}),150000,false);
 shown(service({meetings:['phone'],fees:{phone:45000}}),45000,false);
 // Only the ways that can be chosen now count; when none can, all of them.
 shown(service({meetings:WAYS,fees:FEES},['phone']),150000,true);
 shown(service({meetings:WAYS,fees:FEES},['phone','google_meet']),150000,false);
 shown(service({meetings:WAYS,fees:FEES},WAYS),60000,true);
});

test('fees beside the ways',()=>{
 assert.ok(feesValid(FEES,WAYS) && feesValid(FEES,WAYS,10) && feesValid({chat:2147483647},WAYS));
 for(const [fees,kinds,maximum] of [[{},WAYS],[null,WAYS],[[1],WAYS],['chat',WAYS],[FEES,undefined],[FEES,null],[{in_person:1},WAYS],
   [{chat:0},WAYS],[{chat:-1},WAYS],[{chat:1.5},WAYS],[{chat:'150000'},WAYS],[{chat:2147483648},WAYS],[{chat:214748365},WAYS,10]])
  assert.equal(feesValid(fees,kinds,maximum),false,JSON.stringify([fees,kinds,maximum]));
});

test('a read or a promise that is not whole shows no fee at all',()=>{
 const broken=[null,[],'x',{},service({pricing:{...FIXED,kind:'hourly'}}),service({pricing:{...FIXED,amount_paise:0}}),
  service({pricing:{...FIXED,maximum_questions:11}}),service({pricing:{...FIXED,maximum_questions:0}}),
  service({pricing:{...FIXED,maximum_questions:'1'}}),{...service(),meetings:[]},{...service(),meetings:'phone'},{...service(),fees:FEES},
  service({meetings:['phone'],fees:FEES}),service({meetings:WAYS,fees:{chat:'150000'}}),{...service({fees:{phone:1}}),meetings:[null]},
  service({pricing:{kind:'per_question',amount_paise:1,maximum_questions:10},meetings:WAYS,fees:{chat:214748365}})];
 for(const source of broken){
  refused(()=>wayFee(source,'chat'),'invalid_response');
  refused(()=>feeBeforeChoice(source),'invalid_response');
 }
});

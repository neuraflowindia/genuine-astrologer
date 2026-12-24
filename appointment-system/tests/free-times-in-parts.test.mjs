// Chunk 12, part J (docs/format-3-browser.md, "Free times over a long range"): a range whose answer is over the 65,536
// bytes one answer may hold is asked again in parts sized by that answer's own largest day, and joined: every start once
// and in order, on one set of terms; a range that fits makes the one request it always made. Everything here is invented.
import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {createFormat3Booking,checkedRange,Format3Error} from '../browser/booking/format-3.mjs';
import {localDate} from '../browser/display-formatting.mjs';
import {INSTALLATION,ENVIRONMENT,PROMISE,NEW_PROMISE,SERVICE_ID,addDays,json,memoryStorage,rangeAnswer,refusal} from './owed-panel-fixture.mjs';

const LIMIT=65536,NOW='2030-03-04T18:30:00+00:00';
const refusedAs=code=>error=>error instanceof Format3Error && error.code===code;
const written=ms=>new Date(ms).toISOString().replace('.000Z','+00:00');

/** Every start of one local day, each `step` minutes, in the engine's own key order. */
function dayOf(date,zone,step,length,open=()=>true){
 const slots=[],noon=Date.parse(date+'T12:00:00Z');
 for(let at=noon-30*3600000;at<noon+30*3600000;at+=step*60000)
  if(at>=Date.parse(NOW) && localDate(at,zone)===date)slots.push({ends_at:written(at+length*60000),starts_at:written(at)});
 const kept=open(date)?slots:[];
 return {day:kept.length?'open':'off',date,slots:kept,taken:[]};
}
/** A website open day and night; `change(answer, number of the request)` makes a request answer something else. */
function website({zone='Asia/Kolkata',step=30,length=30,open,change=answer=>answer}={}){
 const requests=[],sizes=[];let running=0,most=0;
 const answer=(from,days,questions=1)=>({days:Array.from({length:days},(_,n)=>dayOf(addDays(from,n),zone,step,length,open)),from,promise:PROMISE,
  service:{id:SERVICE_ID,questions,timezone:zone,provider_id:'tara',amount_paise:150000*questions,duration_minutes:length},server_now:NOW,settings_version:3});
 const fetcher=async(path,init)=>{
  const query=new URL(path,'https://booking.example.test').searchParams,number=requests.push({path,init});most=Math.max(most,++running);
  await new Promise(resolve=>setImmediate(resolve));running--;
  const reply=change(answer(query.get('from'),Number(query.get('days')),Number(query.get('questions'))),number);
  if(reply instanceof Response)return reply;
  sizes.push(JSON.stringify(reply).length);return json(200,reply);
 };
 const booking=createFormat3Booking({installation_id:INSTALLATION,environment:ENVIRONMENT,storage:memoryStorage(),fetcher});
 return {booking,answer,requests,sizes,most:()=>most,asked:()=>requests.map(({path})=>{const q=new URL(path,'https://x.test').searchParams;return [q.get('from'),Number(q.get('days'))];})};
}
const starts=range=>range.days.flatMap(entry=>entry.slots.map(slot=>slot.starts_at));
const FROM='2030-03-05',ask=(days,from=FROM)=>({service_id:SERVICE_ID,from,days});

test('a range that fits makes exactly today\'s one request and gives exactly its answer',async()=>{
 const site=website({open:date=>new Date(date+'T00:00:00Z').getUTCDay()===1});
 const range=await site.booking.times({...ask(21),questions:2});
 assert.deepEqual(site.requests.map(({path})=>path),['/api/availability?service_id=tara-first&from=2030-03-05&days=21&questions=2']);
 const {method,body,credentials,cache,redirect,headers}=site.requests[0].init;
 assert.deepEqual({method,body,credentials,cache,redirect,headers},{method:'GET',body:undefined,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
 assert.deepEqual(range,site.answer(FROM,21,2));
});

for(const [name,zone,step,length,from,days] of [
  ['30-minute steps, no change of clocks','Asia/Kolkata',30,30,FROM,21],['30-minute steps, 90-minute consultations','Asia/Kolkata',30,90,FROM,21],
  ['the clocks go forward','America/New_York',30,30,FROM,21],['the clocks go back','Europe/London',30,45,'2030-10-20',21],
  ['5-minute steps','Asia/Kolkata',5,30,FROM,21],['5-minute steps, the clocks go forward','America/New_York',5,30,FROM,7]])
 test('open day and night, '+name+': every start once and in order, each part within the limit',async()=>{
  const site=website({zone,step,length}),range=await site.booking.times(ask(days,from)),truth=site.answer(from,days);
  assert.deepEqual(range,truth);assert.ok(Object.isFrozen(range) && Object.isFrozen(range.days[days-1].slots[0]));
  const all=starts(range);assert.equal(new Set(all).size,all.length);assert.deepEqual(all,[...all].sort());
  // The first request is today's; the parts then cover the days once, in order, and all fit.
  const [whole,...parts]=site.asked();assert.deepEqual(whole,[from,days]);
  assert.ok(site.sizes[0]>LIMIT);assert.ok(site.sizes.slice(1).every(size=>size<=LIMIT),site.sizes.join());
  assert.deepEqual(parts.flatMap(([first,count])=>Array.from({length:count},(_,n)=>addDays(first,n))),truth.days.map(entry=>entry.date));
  // No smaller than needed: two parts together would not fit.
  assert.ok(site.sizes[1]+site.sizes[2]>LIMIT || parts.length===1);assert.ok(site.most()<=4,'at most four at a time');
  // The page's next reading asks in parts at once, and a range that fits one part is one request.
  const before=site.requests.length;await site.booking.times(ask(days,from));assert.equal(site.requests.length-before,parts.length);
  await site.booking.times(ask(1,from));assert.deepEqual(site.asked().at(-1),[from,1]);
 });

test('five-minute steps: a week is 2,016 starts and is asked two days at a time',async()=>{
 const site=website({step:5}),range=await site.booking.times(ask(7));
 assert.equal(starts(range).length,2016);assert.deepEqual(site.asked(),[[FROM,7],[FROM,2],['2030-03-07',2],['2030-03-09',2],['2030-03-11',1]]);
 // The counts docs/format-3-browser.md gives for a first reading of 21 days.
 for(const [step,count] of [[30,3],[5,12]]){const first=website({step});await first.booking.times(ask(21));assert.equal(first.requests.length,count);}
});

test('days that grow fuller later make the parts smaller again, never a start lost',async()=>{
 // The first 12 days open every 30 minutes, the later ones every 10.
 const busy=addDays(FROM,12),site=website({change:value=>({...value,days:value.days.map(entry=>dayOf(entry.date,'Asia/Kolkata',entry.date>=busy?10:30,30))})});
 const range=await site.booking.times(ask(21));
 assert.deepEqual(range.days,Array.from({length:21},(_,n)=>dayOf(addDays(FROM,n),'Asia/Kolkata',n>=12?10:30,30)));
 const counts=site.asked().map(([,count])=>count);assert.ok(counts.at(-1)<=5 && counts.length<20,counts.join());
});

test('two readings of one service at once both end, and the smaller size is kept',async()=>{
 const site=website({step:5});const [week,fortnight]=await Promise.all([site.booking.times(ask(7)),site.booking.times(ask(14))]);
 assert.deepEqual([week.days.length,fortnight.days.length],[7,14]);
});

test('a save between two parts: all of it is asked again, and the answer is on the new terms only',async()=>{
 for(const later of [value=>({...value,promise:NEW_PROMISE}),value=>({...value,service:{...value.service,amount_paise:170000}})]){
  const site=website({change:(value,number)=>number>=3?later(value):value});
  const range=await site.booking.times(ask(21));
  assert.deepEqual([range.promise,range.service],[later(site.answer(FROM,1)).promise,later(site.answer(FROM,1)).service]);
  assert.deepEqual(range.days,site.answer(FROM,21).days);assert.equal(site.requests.length,5,'the whole, two parts, and both again');
 }
});

test('terms that never settle are asked three times, then the page is told to refresh',async()=>{
 const site=website({change:(value,number)=>({...value,promise:String(number%10).repeat(64)})});
 await assert.rejects(site.booking.times(ask(21)),refusedAs('context_expired'));assert.equal(site.requests.length,7);
});

// 2.0.0-rc.3, the review of 23 December 2026 (its finding 10): the engine answers 60 readings a minute, and a long range open
// day and night takes more. Before this, one "please wait" lost the whole range.
const waits=async(run,seconds)=>{
 mock.timers.enable({apis:['setTimeout']});
 try{
  let settled=false;const result=run().finally(()=>{settled=true;});result.catch(()=>{});let waited=0;
  for(let turn=0;turn<20000 && !settled;turn++){
   for(let i=0;i<4 && !settled;i++)await new Promise(resolve=>setImmediate(resolve));
   if(!settled){mock.timers.tick(1000);waited++;}
  }
  assert.ok(settled);seconds?.(waited);return await result;
 }finally{mock.timers.reset();}
};
test('a long range waits when the website says so and goes on with the parts it still needs',async()=>{
 let minute=0,used=0;const refused=[];
 const site=website({step:5,change:(value,number)=>{
  if(++used>60){refused.push(number);return refusal(429,'please_wait',{headers:{'retry-after':'30'}});}
  return value;}});
 // After the pause the website answers again.
 const range=await waits(async()=>{const open=setTimeout(()=>{used=0;minute++;},29000);try{return await site.booking.times(ask(150));}finally{clearTimeout(open);}},
  waited=>assert.ok(waited>=30 && waited<45,waited+' seconds'));
 assert.equal(range.days.length,150);assert.equal(minute,1);assert.ok(refused.length>=1 && refused.length<=4);
 const all=starts(range);assert.equal(all.length,150*288);assert.equal(new Set(all).size,all.length);assert.deepEqual(all,[...all].sort());
 // Only the refused parts are asked again: every other day was asked for once after the first, whole reading.
 assert.equal(site.requests.length,1+75+refused.length);assert.ok(site.most()<=4);
});

test('a wait is ended by the page, has a limit, and is never made for a single reading or another refusal',async()=>{
 const refuse=(seconds,from=4)=>(value,number)=>number>=from?refusal(429,'please_wait',seconds?{headers:{'retry-after':String(seconds)}}:{}):value;
 const endless=website({step:5,change:refuse(30)});
 await waits(()=>assert.rejects(endless.booking.times(ask(21)),error=>refusedAs('please_wait')(error) && error.retryAfter===30 && error.status===429),
  waited=>assert.ok(waited>=119 && waited<=125,'two minutes at most: '+waited));
 const long=website({step:5,change:refuse(3600)});
 await assert.rejects(long.booking.times(ask(21)),error=>refusedAs('please_wait')(error) && error.retryAfter===3600);
 assert.equal(long.requests.length,5,'the whole and the first four parts: an hour is not waited for');
 const unsaid=website({step:5,change:refuse(0)});await assert.rejects(unsaid.booking.times(ask(21)),refusedAs('please_wait'));assert.equal(unsaid.requests.length,5);
 const whole=website({change:refuse(30,1)});await assert.rejects(whole.booking.times(ask(21)),error=>refusedAs('please_wait')(error) && error.retryAfter===30);
 assert.equal(whole.requests.length,1);
 const stop=new AbortController(),left=website({step:5,change:refuse(30)}),began=Date.now();
 const reading=left.booking.times(ask(21),stop.signal);setTimeout(()=>stop.abort(),200);
 await assert.rejects(reading,refusedAs('request_cancelled'));assert.equal(left.requests.length,5);assert.ok(Date.now()-began<15000);
});

test('a save during the wait: all of it is asked again on the new terms',async()=>{
 const site=website({change:(value,number)=>number===3?refusal(429,'please_wait',{headers:{'retry-after':'2'}}):number>3?{...value,promise:NEW_PROMISE}:value});
 const range=await waits(()=>site.booking.times(ask(21)));assert.equal(range.promise,NEW_PROMISE);assert.deepEqual(range.days,site.answer(FROM,21).days);
});

test('every start a day can hold is taken: the steps of five minutes and the starts added to them',()=>{
 // 086: 28 windows with 24 added starts each, every start on a whole minute; the largest is far above 288.
 const minutes=count=>Array.from({length:count},(_,n)=>Date.parse('2030-03-04T18:30:00Z')+n*60000);
 const range=(slots,taken=[])=>({settings_version:3,service:{id:SERVICE_ID,questions:1,timezone:'Asia/Kolkata',provider_id:'tara',amount_paise:150000,duration_minutes:30},
  promise:PROMISE,server_now:NOW,from:FROM,days:[{date:FROM,day:slots.length?'open':'full',slots:slots.map(at=>({starts_at:written(at),ends_at:written(at+1800000)})),taken:taken.map(written)}]});
 const asked={...ask(1),questions:1};
 const five=minutes(1440).filter((_,n)=>n%5===0),extra=five[0]+2*60000;
 const withExtra=[...five,extra].sort((a,b)=>a-b);assert.equal(withExtra.length,289);
 assert.equal(checkedRange(range(withExtra),asked).days[0].slots.length,289);
 assert.equal(checkedRange(range([],withExtra),asked).days[0].taken.length,289);
 assert.equal(checkedRange(range(minutes(1440)),asked).days[0].slots.length,1440);
 assert.throws(()=>checkedRange(range([...minutes(1440),five[0]+30000].sort((a,b)=>a-b)),asked),refusedAs('invalid_response'),'more starts than the day has minutes');
});

test('one failed part fails the whole call with its own code, and no further part is asked',async()=>{
 const wrong=website({change:(value,number)=>number===3?{...value,settings_version:2}:value});
 await assert.rejects(wrong.booking.times(ask(21)),refusedAs('invalid_response'));
 const stop=new AbortController(),cancelled=website({change:(value,number)=>{if(number===2)stop.abort();return value;}});
 await assert.rejects(cancelled.booking.times(ask(21),stop.signal),refusedAs('request_cancelled'));
});

test('an answer that is too large and cannot be made smaller fails as it does today, after one request',async()=>{
 const filler='x'.repeat(LIMIT+1);
 for(const [days,value] of [[21,{filler}],[1,{days:[{date:FROM,filler}]}],[21,{days:[{date:FROM,filler}]}],
   // Something large before the days, so their measured size would not make a part smaller.
   [2,{filler:'x'.repeat(65000),days:[{date:FROM,a:'y'.repeat(300)},{date:addDays(FROM,1),a:'y'.repeat(300)}]}]]){
  const site=website({change:()=>value});await assert.rejects(site.booking.times(ask(days)),refusedAs('invalid_response'));assert.equal(site.requests.length,1);
 }
 const gone=website({change:()=>new Response('<html></html>',{status:200,headers:{'content-type':'text/html'}})});
 await assert.rejects(gone.booking.times(ask(3)),refusedAs('temporarily_unavailable'));
});

test('the joined answer carries the earliest server time, whichever part it came from',async()=>{
 const times=['2030-03-04T18:30:00+00:00','2030-03-04T18:29:58+00:00','2030-03-04T18:29:59+00:00'];
 const site=website({step:10,change:(value,number)=>({...value,server_now:times[number%3]})});
 const range=await site.booking.times(ask(21));assert.equal(range.server_now,times[1]);
 assert.ok(checkedRange(structuredClone(range),{...ask(21),questions:1}),'and is still a valid range');
 assert.deepEqual(rangeAnswer({days:1}).promise,PROMISE);
});

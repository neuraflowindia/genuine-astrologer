// 2.0.0-rc.3: the customer cancels a booking by themselves (browser/booking/format-3-cancel.mjs, the member `cancel` in
// format-3-lookup.mjs, and what transport.mjs keeps of a refused answer). docs/format-3-lookup.md, "Cancelling a booking".
// Everyone and everything here is invented. Run from the release folder: node --test tests/format-3-cancel.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createTransport,RequestError} from '../browser/transport.mjs';
import {allowedPath,createCancel,cancelWords,refundWords,cancelledWords,cancelledMoneyWords,Format3Error} from '../browser/booking/format-3-cancel.mjs';
import * as lookup from '../browser/booking/format-3-lookup.mjs';
import {messageFor} from '../browser/booking/messages.mjs';
import {createEngine,json,refusal,failure,paidReceipt,SERVER_NOW} from './owed-panel-fixture.mjs';

const ID='7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d';
const TOKEN='l1.k1.'+'A'.repeat(22)+'.'+'b'.repeat(64);
const GRANT='5'.repeat(64);
const OFFER={refund:'full',amount_paise:150000,full_until:'2030-03-06T10:00:00+05:30',free_move:true};
const LATE={refund:'none',amount_paise:0,full_until:'2030-03-04T02:00:00+00:00',free_move:true};
const SHOWN={booking_revision:1,cancel:OFFER};
const PATH='/api/booking/cancel';
const done=(changes={})=>json(200,{code:'cancelled',revision:2,refund:'full',amount_paise:150000,email:true,...changes});
const changedAnswer=(changes={})=>json(409,{code:'cancel_changed',cancel:LATE,booking_revision:2,...changes});
const make=()=>{const engine=createEngine();return {engine,page:createCancel({fetcher:engine.fetcher})};};
const operations=engine=>engine.sent(PATH).map(request=>request.body.operation_id);

test('it sends the proof, exactly what the page showed and its own operation',async()=>{
 for(const proof of [{token:TOKEN},{grant:GRANT,request_id:ID}]){
  const {engine,page}=make();engine.next(PATH,done());
  const answer=await page.cancel(proof,SHOWN);
  assert.deepEqual({...answer},{code:'cancelled',revision:2,refund:'full',amount_paise:150000,email:true});assert.ok(Object.isFrozen(answer));
  const {operation_id,...body}=engine.requests[0].body;
  assert.match(operation_id,/^[a-f0-9-]{36}$/);
  assert.deepEqual(body,{...proof,revision:1,refund:'full',amount_paise:150000});
  assert.equal(engine.requests.length,1);assert.equal(engine.requests[0].method,'POST');
 }
});

test('a lost answer, a wait or a broken one sends the same operation again; a settled one starts a new one',async()=>{
 const {engine,page}=make();
 engine.next(PATH,'network',refusal(429,'please_wait',{headers:{'retry-after':'20'}}),refusal(503,'temporarily_unavailable'),json(200,{code:'cancelled'}),
  json(409,{code:'cancel_changed',cancel:{...LATE,refund:'refund'},booking_revision:2}),done());
 const codes=[];
 for(let turn=0;turn<5;turn++){const error=await failure(page.cancel({token:TOKEN},SHOWN));assert.ok(error instanceof Format3Error);codes.push(error.code);
  if(error.code==='please_wait')assert.equal(error.retryAfter,20);}
 assert.deepEqual(codes,['temporarily_unavailable','please_wait','temporarily_unavailable','invalid_response','invalid_response']);
 assert.equal((await page.cancel({token:TOKEN},SHOWN)).code,'cancelled');
 assert.equal(new Set(operations(engine)).size,1,'one press, one operation, however often it is sent');
 for(const code of ['cancel_closed','request_conflict'])engine.next(PATH,refusal(409,code));
 for(const code of ['cancel_closed','request_conflict'])assert.equal((await failure(page.cancel({token:TOKEN},SHOWN))).code,code);
 engine.next(PATH,done());await page.cancel({token:TOKEN},SHOWN);
 assert.equal(new Set(operations(engine)).size,4,'each of these settled its own');
 // Something else shown is something else asked for.
 engine.next(PATH,'network',done({revision:3,refund:'none',amount_paise:0}));
 await failure(page.cancel({token:TOKEN},SHOWN));await page.cancel({token:TOKEN},{booking_revision:2,cancel:LATE});
 assert.equal(new Set(operations(engine)).size,6);
});

test('what changed meanwhile comes back as it is now, and nothing was cancelled',async()=>{
 const {engine,page}=make();engine.next(PATH,changedAnswer(),done({revision:3,refund:'none',amount_paise:0}));
 const now=await page.cancel({token:TOKEN},SHOWN);
 assert.deepEqual(JSON.parse(JSON.stringify(now)),{code:'cancel_changed',cancel:LATE,booking_revision:2});assert.ok(Object.isFrozen(now.cancel));
 assert.equal((await page.cancel({token:TOKEN},now)).code,'cancelled');
 assert.equal(new Set(operations(engine)).size,2);
 for(const broken of [{booking_revision:0},{extra:1},{cancel:null}]){
  const next=make();next.engine.next(PATH,changedAnswer(broken));
  assert.equal((await failure(next.page.cancel({token:TOKEN},SHOWN))).code,'invalid_response');
 }
});

test('a page opened from the link gets its context once; a code without its page has ended',async()=>{
 const {engine,page}=make();
 engine.next(PATH,refusal(403,'context_expired'),done());
 assert.equal((await page.cancel({token:TOKEN},SHOWN)).code,'cancelled');
 assert.deepEqual(engine.requests.map(request=>request.route),[PATH,'/api/checkout-context',PATH]);
 assert.deepEqual(engine.requests[1].body,{});assert.equal(new Set(operations(engine)).size,1);
 engine.next(PATH,refusal(403,'context_expired'),refusal(403,'context_expired'));
 assert.equal((await failure(page.cancel({token:TOKEN},SHOWN))).code,'context_expired');
 engine.next(PATH,refusal(403,'context_expired'));engine.next('/api/checkout-context',refusal(404,'page_unavailable'));
 assert.equal((await failure(page.cancel({token:TOKEN},SHOWN))).code,'page_unavailable');
 const before=engine.requests.length;engine.next(PATH,refusal(403,'context_expired'));
 const ended=await failure(page.cancel({grant:GRANT,request_id:ID},SHOWN));
 assert.equal(ended.code,'lookup_expired');assert.equal(ended.status,403);assert.equal(engine.requests.length,before+1);
});

test('nothing is sent without one good proof and what the page showed',async()=>{
 const {engine,page}=make();
 for(const proof of [undefined,null,{},{token:'x'},{token:7},{token:TOKEN,request_id:ID},{grant:GRANT},{grant:'x',request_id:ID},{grant:5,request_id:ID},
  {grant:GRANT,request_id:'x'},{full_name:'Nila Varma',phone:'+919800000456'}])
  assert.equal((await failure(page.cancel(proof,SHOWN))).code,'invalid_request',JSON.stringify(proof));
 for(const shown of [undefined,{},{booking_revision:0,cancel:OFFER}])assert.equal((await failure(page.cancel({token:TOKEN},shown))).code,'invalid_request');
 for(const cancel of [undefined,{},{...OFFER,extra:1},{...OFFER,refund:'half'},{...OFFER,amount_paise:-1},{...LATE,amount_paise:1},{...OFFER,full_until:'soon'},{...OFFER,free_move:1}])
  assert.equal((await failure(page.cancel({token:TOKEN},{booking_revision:1,cancel}))).code,'invalid_response',JSON.stringify(cancel));
 assert.equal(engine.requests.length,0);
 for(const options of [{fetcher:null},{fetcher:engine.fetcher,cryptoSource:{}}])assert.throws(()=>createCancel(options),Format3Error);
 assert.equal((await failure(createCancel({fetcher:engine.fetcher,cryptoSource:{randomUUID:()=>'x'}}).cancel({token:TOKEN},SHOWN))).code,'invalid_configuration');
 for(const path of [PATH,'/api/checkout-context'])assert.equal(allowedPath(path),true);
 for(const path of ['/api/booking/cancel/','/api/booking/cancel?x','/api/booking/link','/api/checkout'])assert.equal(allowedPath(path),false);
});

test('an answer about something else than what was sent is not taken for a cancel',async()=>{
 const {engine,page}=make();
 for(const answer of [{refund:'none'},{amount_paise:1},{email:'yes'},{revision:1},{code:'ok'},{who:'x'}]){
  engine.next(PATH,done(answer));assert.equal((await failure(page.cancel({token:TOKEN},SHOWN))).code,'invalid_response',JSON.stringify(answer));
 }
});

test('the link and the code answer what cancelling means; a booking that cannot be cancelled has no such member',async()=>{
 const engine=createEngine();
 const detail=(changes={})=>json(200,{version:1,kind:'detail',receipt:paidReceipt(ID,{},{actions:false}),capabilities:{refresh:true,download_pdf:true},...changes});
 const link=lookup.createLinkLookup({fetcher:engine.fetcher}),code=lookup.createCodeLookup({fetcher:engine.fetcher});
 assert.throws(()=>code.proof(ID),error=>error.code==='lookup_expired');assert.throws(()=>code.proof('x'),error=>error.code==='invalid_request');
 engine.next('/api/booking/lookup/start',json(200,{code:'code_sent',challenge:ID,channel:'sms',expires_at:SERVER_NOW,resend_at:SERVER_NOW,sends_left:2,tries_left:5}));
 engine.next('/api/booking/lookup/check',json(200,{code:'verified',grant:GRANT,expires_at:SERVER_NOW}));
 await code.start({phone:'+919800000456',language:'en'});await code.check('123456');
 const proof=code.proof(ID);
 assert.deepEqual({...proof},{grant:GRANT,request_id:ID});assert.ok(Object.isFrozen(proof));
 for(const [route,read] of [['/api/booking/link',()=>link.open(TOKEN)],['/api/booking/lookup/list',()=>code.detail(ID)]]){
  engine.next(route,detail({cancel:OFFER}),detail(),detail({cancel:{...OFFER,by:'x'}}),detail({who:'x'}));
  const opened=await read();
  assert.deepEqual({...opened.cancel},OFFER);assert.ok(Object.isFrozen(opened.cancel));
  assert.equal('cancel' in await read(),false);
  assert.equal((await failure(read())).code,'invalid_response');assert.equal((await failure(read())).code,'invalid_response');
 }
 // What was read is what is sent.
 engine.next('/api/booking/link',detail({cancel:OFFER}));engine.next(PATH,done());
 const opened=await link.open(TOKEN);
 const page=createCancel({fetcher:engine.fetcher});
 assert.equal((await page.cancel({token:TOKEN},{booking_revision:opened.booking.booking_revision,cancel:opened.cancel})).code,'cancelled');
 // A name and a number are never offered it, even if an answer said so.
 engine.next('/api/booking/details',detail({cancel:OFFER}));
 assert.equal((await failure(lookup.createLookup({fetcher:engine.fetcher}).detail({full_name:'Nila Varma',phone:'+919800000456'},ID))).code,'invalid_response');
});

test('a cancelled booking opened again says what comes back, by the link and by the code, in the words of the cancel',async()=>{
 const engine=createEngine(),FULL={refund:'full',amount_paise:150000};
 const detail=(changes={},state={appointment_state:'cancelled',cancelled_at:SERVER_NOW})=>json(200,
  {version:1,kind:'detail',receipt:paidReceipt(ID,state,{actions:false}),capabilities:{refresh:true,download_pdf:true},...changes});
 const link=lookup.createLinkLookup({fetcher:engine.fetcher}),code=lookup.createCodeLookup({fetcher:engine.fetcher});
 engine.next('/api/booking/lookup/start',json(200,{code:'code_sent',challenge:ID,channel:'sms',expires_at:SERVER_NOW,resend_at:SERVER_NOW,sends_left:2,tries_left:5}));
 engine.next('/api/booking/lookup/check',json(200,{code:'verified',grant:GRANT,expires_at:SERVER_NOW}));
 await code.start({phone:'+919800000456',language:'en'});await code.check('123456');
 for(const [route,read] of [['/api/booking/link',()=>link.open(TOKEN)],['/api/booking/lookup/list',()=>code.detail(ID)]]){
  engine.next(route,detail({cancelled:FULL}),detail());
  const opened=await read();
  assert.deepEqual([{...opened.cancelled},'cancel' in opened,opened.booking.appointment_state],[FULL,false,'cancelled']);assert.ok(Object.isFrozen(opened.cancelled));
  assert.equal('cancelled' in await read(),false,'an older engine, or nothing to say');
  for(const broken of [null,{},{...FULL,by:'x'},{...FULL,refund:'half'},{refund:'none',amount_paise:1},{refund:'full',amount_paise:-1},{refund:'full',amount_paise:'1'}]){
   engine.next(route,detail({cancelled:broken}));assert.equal((await failure(read())).code,'invalid_response',JSON.stringify(broken));
  }
  engine.next(route,detail({cancelled:FULL},{}));assert.equal((await failure(read())).code,'invalid_response','a booking that stands is not cancelled');
 }
 engine.next('/api/booking/details',detail({cancelled:FULL}));
 assert.equal((await failure(lookup.createLookup({fetcher:engine.fetcher}).detail({full_name:'Nila Varma',phone:'+919800000456'},ID))).code,'invalid_response');
 // One sentence, the same as the cancel's own; the amount already returned and nothing paid as before.
 for(const language of ['en','hi','hi-Latn','mr'])for(const said of [FULL,{refund:'full',amount_paise:0},{refund:'none',amount_paise:0},{refund:'talk',amount_paise:0}])
  assert.equal(cancelledWords({...said,email:false},language),cancelWords(language).done+' '+cancelledMoneyWords(said,language));
 assert.deepEqual([FULL,{refund:'full',amount_paise:0},{refund:'none',amount_paise:0},{refund:'talk',amount_paise:0},{refund:'nothing_paid',amount_paise:0}].map(said=>cancelledMoneyWords(said)),
  ['You will get ₹1,500 back.','Your payment was already returned.','You will not get your money back.','We will talk to you about your payment.','']);
 assert.throws(()=>cancelledMoneyWords({refund:'half',amount_paise:0}));
});

test('the transport keeps only what the caller\'s own check takes from a refused answer',async()=>{
 const answer=()=>json(409,{code:'cancel_changed',private:'not kept',cancel:1});
 const request=createTransport({allowed:()=>true,fetcher:async()=>answer()});
 const plain=await failure(request('/api/x',{body:{}}));
 assert.equal(plain.facts,null);assert.equal(JSON.stringify(plain).includes('not kept'),false);
 assert.deepEqual((await failure(request('/api/x',{body:{},kept:data=>({took:data.cancel})}))).facts,{took:1});
 const broken=await failure(request('/api/x',{body:{},kept:()=>{throw new RequestError('invalid_response');}}));
 assert.equal(broken.code,'invalid_response');assert.equal(broken.facts,null);
 assert.equal((await failure(request('/api/x',{body:{},kept:()=>{throw new Error('own fault');}}))).code,'temporarily_unavailable');
 assert.equal(new RequestError().facts,null);
});

test('few plain words in the three languages, and never that money was returned before it was',()=>{
 const names=['button','ask','confirm','keep','done','changed','closed','again'];
 for(const language of ['en','hi','hi-Latn']){
  const words=cancelWords(language);assert.deepEqual(Object.keys(words),names);assert.ok(Object.isFrozen(words));
  for(const word of Object.values(words))assert.ok(word.length>3 && word.length<90,word);
  assert.match(refundWords(OFFER,language),/₹1,500/);
  assert.equal(refundWords({...OFFER,refund:'nothing_paid',amount_paise:0},language),'');
  assert.ok(refundWords(LATE,language).startsWith(refundWords({...LATE,free_move:false},language)+' '),'the free move is named beside it');
  assert.equal(cancelledWords({refund:'nothing_paid',amount_paise:0,email:false},language),words.done);
  const all=JSON.stringify([words,...[OFFER,LATE,{...LATE,refund:'talk'},{...OFFER,amount_paise:0}].map(offer=>refundWords(offer,language))]);
  assert.doesNotMatch(all,/refunded|in advance|online only|office/i);
  assert.doesNotMatch(all,/\bnahi\b/,'"nahin", as the messages write it');
 }
 // The review of 23 December 2026 (S4, minor 1 to 4): each sentence answers what the customer asks at that moment.
 const said=name=>['en','hi','hi-Latn'].map(language=>cancelWords(language)[name]);
 assert.deepEqual(said('again'),['We are not sure it was cancelled. Please press again.','पक्का नहीं है कि बुकिंग रद्द हुई या नहीं। कृपया फिर से दबाएँ।','Pakka nahin hai ki booking cancel hui ya nahin. Kripya phir se dabayein.']);
 assert.deepEqual(said('keep'),['Keep my booking','बुकिंग रहने दें','Booking rehne dein']);
 assert.deepEqual(said('changed'),['Your booking has changed. Please check it again.','आपकी बुकिंग में बदलाव हुआ है। कृपया फिर से देखें।','Aapki booking mein badlav hua hai. Kripya phir se dekhein.']);
 const mailed=language=>cancelledWords({refund:'nothing_paid',amount_paise:0,email:true},language).slice(cancelWords(language).done.length+1);
 assert.deepEqual(['en','hi','hi-Latn'].map(mailed),['We are sending you an email.','हम आपको ईमेल भेज रहे हैं।','Hum aapko email bhej rahe hain.']);
 assert.equal(cancelledWords({refund:'full',amount_paise:150000,email:true}),'Your booking is cancelled. You will get ₹1,500 back. We are sending you an email.');
 assert.equal(refundWords({...OFFER,amount_paise:0}),'Your payment was already returned.');
 assert.equal(refundWords({...LATE,refund:'talk'},'mr'),refundWords({...LATE,refund:'talk'},'en'));
 assert.deepEqual(cancelWords('mr'),cancelWords());assert.equal(cancelledWords({refund:'none',amount_paise:0,email:false},'mr'),'Your booking is cancelled. You will not get your money back.');
});

test('nothing the browser holds could say who asked for anything',async()=>{
 for(const name of ['format-3-cancel.mjs','format-3-lookup.mjs']){
  const source=await readFile(new URL('../browser/booking/'+name,import.meta.url),'utf8');
  for(const word of ['asked_by','localStorage','sessionStorage','console.'])assert.equal(source.includes(word),false,name+' '+word);
 }
});

// The review of 23 December 2026 (M1): the guide's example made a new page for every press, so a customer whose booking was
// cancelled the first time, with the answer lost on the way, read that it can no longer be cancelled. The example is run here.
test("the guide's own example: a second press after a lost answer says it is cancelled, and a closed one is looked at first",async()=>{
 const guide=await readFile(new URL('../docs/format-3-lookup.md',import.meta.url),'utf8');
 const example=guide.slice(guide.indexOf('**On the page** (`browser/booking/format-3-cancel.mjs`)')).split('```js\n')[1].split('```')[0];
 const page=async(...states)=>{
  const engine=createEngine(),shown=[];
  const links={open:async()=>({booking:{booking_revision:1,appointment_state:states.shift()},cancel:OFFER})};
  const run=new (Object.getPrototypeOf(async()=>{}).constructor)('links','token','createCancel','refundWords','cancelledWords','cancelWords','messageFor','show','showAgain',
   example+'\nreturn press;');
  const press=await run(links,TOKEN,()=>createCancel({fetcher:engine.fetcher}),refundWords,cancelledWords,cancelWords,messageFor,text=>shown.push(text),text=>shown.push('again: '+text));
  return {engine,shown,press};
 };
 const lost=await page('confirmed');lost.engine.next(PATH,'network',done());
 await lost.press();await lost.press();
 assert.deepEqual(lost.shown,['You will get ₹1,500 back.',cancelWords('en').again,'Your booking is cancelled. You will get ₹1,500 back. We are sending you an email.']);
 assert.equal(new Set(operations(lost.engine)).size,1);
 for(const [now,said] of [['cancelled',cancelWords('en').done],['confirmed',cancelWords('en').closed]]){
  const other=await page('confirmed',now);other.engine.next(PATH,refusal(409,'cancel_closed'));await other.press();
  assert.equal(other.shown.at(-1),said);
 }
 const moved=await page('confirmed','confirmed');moved.engine.next(PATH,changedAnswer(),refusal(404,'link_unavailable'));
 await moved.press();await moved.press();
 assert.deepEqual(moved.shown.slice(1),['again: '+cancelWords('en').changed,'This link no longer opens a booking. Ask for a code to see your bookings.']);
});

// Chunk 12, part H (docs/format-3-browser.md, "Where a payment stands"; docs/format-3-payments.md, "Razorpay's window"):
// Razorpay's window starts with the booking's own number and address and closes with the held time, measured by the
// server's clock; and whatever happens to the window, the page can say "We're checking your payment" with the booking
// number and is never told to offer a second payment while the first may still arrive. Everything here is invented.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRazorpay} from '../browser/booking/razorpay.mjs';
import {createBookingController} from '../browser/booking/controller.mjs';
import {createReceiptStore} from '../browser/booking/credentials.mjs';
import {RequestError} from '../browser/transport.mjs';
import {format3Policy} from '../browser/booking/protocol.mjs';
import {messageFor} from '../browser/booking/messages.mjs';
import {Format3Error,PAYMENT_SECONDS,allowedPath,createFormat3Booking,holdClock,paymentOutcome} from '../browser/booking/format-3.mjs';
import {installation_id,epoch,now,answer,read,day,receipt,launch,paid} from './booking-browser-format-3-fixture.mjs';
import * as panel from './owed-panel-fixture.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settings={name:'Example Practice',description:'Consultation',color:'#26483d'};
const signed={razorpay_order_id:'order_fixture',razorpay_payment_id:'pay_fixture',razorpay_signature:'a'.repeat(64)};
const ID='0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8f';
const iso=ms=>new Date(ms).toISOString();
const lasting=(seconds,changes={})=>({hold_expires_at:iso(now+seconds*1000),server_now:iso(now),...changes});

/** Razorpay's script: keeps what each window was made with; `timers` run by hand. */
function provider(){
 const windows=[],timers=new Map();let next=0;
 const windowObject={Razorpay:function(options){const it={options,opened:0,closed:0};windows.push(it);
  this.open=()=>{it.opened++;};this.close=()=>{it.closed++;options.modal.ondismiss();};}};
 const gateway=createRazorpay({...settings,windowObject,documentObject:{},setTimer:(run,after)=>{timers.set(++next,{run,after});return next;},
  clearTimer:id=>timers.delete(id)});
 return {gateway,windows,timers};
}

// ---- The held time's clock ----
test('the seconds left come from the server\'s two times: a wrong clock on the visitor\'s computer changes nothing',()=>{
 for(const wrong of [-400*86400000,-3600000,0,3600000,400*86400000]){
  let wall=now+wrong,steady=5;const left=holdClock(lasting(600),{wall:()=>wall,steady:()=>steady});
  assert.equal(left(),600);
  wall+=20400;steady+=20400;assert.equal(left(),579,'whole seconds, rounded down');
  // Set right in between: the steady clock still counts; and a computer that slept is counted by the wall clock.
  wall-=7200000;assert.equal(left(),579);
  wall=now+wrong+300000;assert.equal(left(),300);
 }
 assert.ok(holdClock(lasting(600))()>=599);
 assert.ok(Number.isNaN(holdClock({hold_expires_at:null,server_now:iso(now)})()),'no held time');
});

// ---- The window ----
test('the window starts with the booking\'s number and address and ends with the held time',()=>{
 const p=provider(),{checkout}=launch(ID);let wall=now;
 const left=holdClock(lasting(600),{wall:()=>wall,steady:()=>0});wall+=1500;
 p.gateway.open(checkout,{onSuccess(){},onClose(){},contact:{phone:'+44 (1234) 567-890',email:'nila@example.com'},left});
 const {options}=p.windows[0];
 assert.deepEqual(options.prefill,{contact:'+441234567890',email:'nila@example.com'});assert.equal(options.timeout,598);
 assert.deepEqual(Object.keys(options.modal),['ondismiss'],'nothing else about closing is set');
 assert.equal('retry' in options || 'config' in options || 'readonly' in options,false);
});

test('a number or address Razorpay would not take is left out, and an older caller\'s window is made as before',()=>{
 const p=provider(),{checkout}=launch(ID),open=more=>{p.gateway.open(checkout,{onSuccess(){},onClose(){},...more});return p.windows.at(-1).options;};
 for(const [contact,expected] of [[{phone:'9876543210',email:'nila'},undefined],[{phone:'',email:null},undefined],[{},undefined],
  [{phone:42,email:'x'.repeat(250)+'@example.com'},undefined],[{phone:'+919876543210',email:null},{contact:'+919876543210'}],
  [{phone:'',email:'nila@example.com'},{email:'nila@example.com'}]])assert.deepEqual(open({contact}).prefill,expected,JSON.stringify(contact));
 assert.deepEqual(Object.keys(open({})),['key','order_id','amount','currency','name','description','theme','handler','modal']);
 assert.equal(p.timers.size,0);
});

test('with under a minute of the held time left, or none known, no window opens',()=>{
 const p=provider(),{checkout}=launch(ID);
 for(const seconds of [PAYMENT_SECONDS-1,0,-5,NaN])
  assert.throws(()=>p.gateway.open(checkout,{onSuccess(){},onClose(){},left:()=>seconds}),error=>error instanceof RequestError && error.code==='hold_ended');
 assert.equal(p.windows.length,0);
 p.gateway.open(checkout,{onSuccess(){},onClose(){},left:()=>PAYMENT_SECONDS});assert.equal(p.windows[0].options.timeout,60);
 assert.match(messageFor(new RequestError('hold_ended')),/run out/);
});

test('a window Razorpay ends without saying so is still reported, once; a success or a close stops the wait',()=>{
 const p=provider(),{checkout}=launch(ID);let closes=0,successes=0;
 const open=()=>p.gateway.open(checkout,{onSuccess(){successes++;},onClose(){closes++;},left:()=>300});
 open();assert.deepEqual([...p.timers.values()].map(timer=>timer.after),[305000]);
 [...p.timers.values()][0].run();assert.equal(closes,1);p.windows[0].options.modal.ondismiss('timeout');assert.equal(closes,1);
 p.windows[0].options.handler(signed);assert.equal(successes,1,'a late success is still handed on');assert.equal(p.timers.size,0);
 open();p.windows[1].options.modal.ondismiss();assert.deepEqual([closes,p.timers.size],[2,0]);
 open();p.windows[2].options.handler(signed);assert.deepEqual([successes,p.timers.size],[2,0]);
 const close=open();close();assert.deepEqual([p.windows[3].closed,closes,p.timers.size],[1,2,0]);
});

// ---- The one word ----
test('the outcome of every receipt: a payment is offered only while nobody can be paying',()=>{
 const word=(changes,options)=>paymentOutcome(receipt(ID,changes),options),fresh={opened:false};
 for(const options of [undefined,{opened:true},fresh]){
  assert.equal(word({appointment_state:'confirmed'},options),'confirmed');assert.equal(word({appointment_state:'cancelled'},options),'cancelled');
  assert.equal(word({appointment_state:'payment_review'},options),'checking_payment');
  assert.equal(word({appointment_state:'expired',next_actions:['choose_new_time']},options),'hold_ended');
  for(const payment_state of ['pending','captured','refunded','partially_refunded','needs_attention'])
   assert.equal(word({payment_state},options),'checking_payment',payment_state);
 }
 // The safe answer is the default: a page that does not know whether a window was opened never offers another payment.
 for(const appointment_state of ['held','expired'])for(const payment_state of ['unobserved','failed_observed']){
  assert.equal(word({appointment_state,payment_state}),'checking_payment');
  assert.equal(word({appointment_state,payment_state},fresh),appointment_state==='held'?'pay':'hold_ended');
 }
 // Without an order ready at Razorpay, or while the engine names no way to pay, there is nothing to pay with yet.
 for(const order_state of ['not_attempted','creating','creation_unknown','failed'])assert.equal(word({order_state},fresh),'checking_payment',order_state);
 assert.equal(word({next_actions:['check_status','contact_support']},fresh),'checking_payment');
 assert.equal(word({next_actions:['resume_payment','check_status']},fresh),'pay');
 assert.equal(word({order_state:'creation_unknown',...lasting(59)},fresh),'hold_ended','the time is over all the same');
 assert.equal(word(lasting(59),fresh),'hold_ended');assert.equal(word({},{opened:false,left:()=>59}),'hold_ended');
 const {next_actions,...detail}=receipt(ID);assert.equal(paymentOutcome(detail),'checking_payment','the lookup\'s detail names no actions');
});

// ---- The version 1/2-shaped controller, over the real window adapter ----
async function controllerFixture({overrides={},stored=false,load=()=>{},language}={}){
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 const receipts=createReceiptStore({installation_id,environment:'test'}),p=provider(),calls=[];
 const policy=()=>format3Policy(answer(),read(),{language});
 if(stored)receipts.prepareReceipt(storage,policy());
 let clock=now,poll,submit=async c=>({receipt:paid(c.request_id)});
 const api=async(path,options={})=>{calls.push(path);
  if(overrides[path])return overrides[path](options);
  if(path==='/api/booking-policy')return policy();
  if(path.startsWith('/api/availability'))return day({service_id:'consultation',day:'2026-10-03',questions:1});
  if(path==='/api/checkout-context')return {ready:true};
  if(path==='/api/checkout/status')return receipt(options.body.request_id);
  return launch(options.body.request_id);};
 let product={enabled:true,verified:true,checking:false,retained_on_epoch:epoch,foreground_revision:0,activation_epoch:epoch},announce;
 const controller=createBookingController({api,receipts,storage:()=>storage,environment:'test',clock:()=>clock,
  payment:{...p.gateway,load:async()=>load(value=>{clock=value;}),rememberAndSubmit:(...given)=>submit(...given)},product:{getSnapshot:()=>product,subscribe:listener=>{announce=listener;return()=>{};}},
  interval:run=>{poll=run;return 1;},clearInterval(){},documentObject:{visibilityState:'visible'}});
 controller.start();await tick();
 const book=async()=>{controller.details('full_name','Nila Varma');controller.details('email',' nila@example.com ');
  controller.details('phone','98765 43210');controller.edit('slot',controller.getSnapshot().slots[0]);controller.acknowledge(true);await controller.checkout();};
 return {controller,calls,overrides,book,windows:p.windows,timers:p.timers,shown:()=>controller.getSnapshot(),window:()=>p.windows.at(-1).options,
  display:changes=>{product={...product,...changes};announce();},
  setClock:value=>{clock=value;},setSubmit:value=>{submit=value;},poll:async()=>{poll();await tick();},
  statuses:()=>calls.filter(path=>path==='/api/checkout/status').length};
}

test('the controller opens the window with the typed number and address and the time left, whatever the visitor\'s clock says',async()=>{
 const f=await controllerFixture();f.setClock(now-86400000);
 assert.equal(f.shown().outcome,'');await f.book();
 assert.deepEqual(f.window().prefill,{contact:'+919876543210',email:'nila@example.com'});
 assert.ok(f.window().timeout>=898 && f.window().timeout<=900,'of 900 held, and no more');
 assert.deepEqual([f.shown().phase,f.shown().outcome],['payment','pay']);f.controller.stop();
});

test('a closed window reads "checking your payment" with the booking number until the server asks the bank; only then can one open again',async()=>{
 const f=await controllerFixture();await f.book();f.window().modal.ondismiss();await tick();
 assert.deepEqual([f.shown().phase,f.shown().outcome,f.shown().receipt.booking_number,f.shown().error],['receipt','checking_payment','40000001','']);
 // The bank says a payment is under way: no launch, still checking.
 f.overrides['/api/checkout/resume']=async({body})=>({receipt:receipt(body.request_id,{payment_state:'pending'}),checkout:null,retry_after:15});
 await f.controller.resume();assert.equal(f.windows.length,1);assert.equal(f.shown().outcome,'checking_payment');
 // The bank says nothing was paid: the engine launches again.
 f.setClock(now+16000);delete f.overrides['/api/checkout/resume'];await f.controller.resume();
 assert.equal(f.windows.length,2);assert.equal(f.shown().outcome,'pay');f.controller.stop();
});

test('a paid window whose confirmation is lost says so in words, keeps checking past the held time, and ends confirmed',async()=>{
 const f=await controllerFixture();await f.book();
 f.setSubmit(async()=>{throw new RequestError('temporarily_unavailable',{status:503,retryAfter:10});});
 f.window().handler(signed);await tick();
 assert.deepEqual([f.shown().phase,f.shown().outcome,f.shown().error,f.shown().retryAt],
  ['receipt','checking_payment',messageFor({code:'payment_checking'}),now+10000]);
 assert.match(f.shown().error,/checking your payment/);assert.equal(f.shown().receipt.booking_number,'40000001');
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['check_status','contact_support']});
 f.setClock(now+10000);await f.poll();assert.deepEqual([f.shown().outcome,f.shown().receipt.appointment_state],['checking_payment','expired']);
 const before=f.statuses();await f.poll();assert.equal(f.statuses(),before+1,'an expired hold is still checked');
 f.overrides['/api/checkout/status']=async({body})=>paid(body.request_id,{meeting_mode:'phone'});await f.poll();
 assert.equal(f.shown().outcome,'confirmed');const ended=f.statuses();await f.poll();assert.equal(f.statuses(),ended);f.controller.stop();
});

test('an expired hold nobody paid for ends once the server says so, and its checks stop',async()=>{
 const f=await controllerFixture();await f.book();
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['choose_new_time']});
 f.window().modal.ondismiss();await tick();assert.equal(f.shown().outcome,'hold_ended');
 const before=f.statuses();await f.poll();assert.equal(f.statuses(),before);
 await f.controller.restart();assert.deepEqual([f.shown().outcome,f.shown().credential],['',null]);f.controller.stop();
});

test('too little of the held time left: no window, the plain words, and the checks go on',async()=>{
 const f=await controllerFixture({overrides:{'/api/checkout':async({body})=>{const value=launch(body.request_id);
  Object.assign(value.receipt,lasting(59));return value;}}});
 await f.book();assert.equal(f.windows.length,0);
 assert.deepEqual([f.shown().phase,f.shown().outcome,f.shown().error],['receipt','hold_ended',messageFor({code:'hold_ended'})]);
 const before=f.statuses();await f.poll();assert.equal(f.statuses(),before+1);f.controller.stop();
});

test('time that passes while Razorpay\'s page loads counts, and a resume that arrives too late opens nothing',async()=>{
 const f=await controllerFixture({load:clock=>clock(now+15000),overrides:{'/api/checkout':async({body})=>{const value=launch(body.request_id);
  Object.assign(value.receipt,lasting(80));return value;}}});
 await f.book();assert.equal(f.window().timeout,65);f.window().modal.ondismiss();await tick();f.setClock(now);
 f.overrides['/api/checkout/resume']=async({body})=>{const value=launch(body.request_id);Object.assign(value.receipt,lasting(70));return value;};
 await f.controller.resume();assert.deepEqual([f.windows.length,f.shown().outcome,f.shown().phase],[1,'hold_ended','receipt']);f.controller.stop();
});

// 2.0.0-rc.3, the review of 23 December 2026 (its finding 6): an answer without a window says why nobody can pay now (the
// order is not made, or a payment is under way), so the page never says `pay` on it, as it did before.
test('an answer with nothing to pay with never reads as payable; the next one that has it opens the window',async()=>{
 for(const changes of [{},{order_state:'creation_unknown',customer_message_code:'checking_payment',next_actions:['check_status','contact_support']}]){
  const waiting=await controllerFixture({overrides:{'/api/checkout':async({body})=>({receipt:receipt(body.request_id,changes),checkout:null,retry_after:15})}});
  await waiting.book();assert.deepEqual([waiting.windows.length,waiting.shown().outcome],[0,'checking_payment']);
  waiting.setClock(now+16000);await waiting.controller.check();await waiting.controller.resume();
  assert.deepEqual([waiting.windows.length,waiting.shown().outcome],[1,'pay']);waiting.controller.stop();
 }
});

test('a payment page that does not load still reads as payable: nobody has paid; after a reload it does not',async()=>{
 const blocked=await controllerFixture({load:()=>{throw new RequestError('payment_unavailable');}});await blocked.book();
 assert.deepEqual([blocked.windows.length,blocked.shown().outcome],[0,'pay']);assert.match(blocked.shown().error,/could not load/);blocked.controller.stop();
 const reloaded=await controllerFixture({stored:true});
 assert.equal(reloaded.shown().outcome,'checking_payment','a reloaded page cannot know whether a payment was started');
 await reloaded.controller.resume();assert.equal(reloaded.windows.length,1);
 assert.equal('prefill' in reloaded.window(),false,'a reloaded page no longer has the number');reloaded.controller.stop();
});

// 2.0.0-rc.3, the review of 23 December 2026 (its findings 4 and 5, S1 and S3).
test('an answer kept during a display check, or shown again by the page, never gives its seconds back',async()=>{
 const f=await controllerFixture({overrides:{'/api/checkout':async({body})=>{f.display({checking:true,verified:false});
  const value=launch(body.request_id);Object.assign(value.receipt,lasting(65));return value;}}});
 await f.book();assert.deepEqual([f.windows.length,f.shown().outcome],[0,'pay']);
 f.overrides['/api/checkout/status']=()=>new Promise(()=>{}); // The page's own question meanwhile finds no answer.
 f.setClock(now+10000);f.display({checking:false,verified:true});await tick();await tick();
 assert.deepEqual([f.windows.length,f.shown().outcome,f.shown().error],[0,'hold_ended',messageFor({code:'hold_ended'})],'55 seconds are too few');
 f.controller.updateReceipt(f.shown().receipt);assert.equal(f.shown().outcome,'hold_ended');
 // A later answer of the server starts its own clock.
 const {next_actions,...held}=f.shown().receipt;
 f.controller.updateReceipt({...held,next_actions,server_now:iso(now+10000),hold_expires_at:iso(now+310000)});
 assert.equal(f.shown().outcome,'pay');f.controller.stop();
});

test('an unpaid hold is asked about until it is over, more slowly after two minutes, and never for ever',async()=>{
 const f=await controllerFixture();await f.book();f.window().modal.ondismiss();await tick();
 assert.equal(f.shown().outcome,'checking_payment');const first=f.statuses();
 for(let turn=0;turn<24;turn++)await f.poll();assert.equal(f.statuses()-first,24,'every 5 seconds for two minutes');
 for(let turn=24;turn<130;turn++)await f.poll();assert.equal(f.statuses()-first,24+18,'then every 30 seconds');
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['choose_new_time']});
 for(let turn=0;turn<6;turn++)await f.poll();assert.equal(f.shown().outcome,'hold_ended');
 const ended=f.statuses();for(let turn=0;turn<12;turn++)await f.poll();assert.equal(f.statuses(),ended);f.controller.stop();
 const never=await controllerFixture();await never.book();never.window().modal.ondismiss();await tick();
 for(let turn=0;turn<1000;turn++)await never.poll();
 assert.ok(never.statuses()<=1+24+63,'about half an hour');never.controller.stop();
});

// 2.0.0-rc.3, 24 December 2026: the engine asks Razorpay as soon as the held time is over and lets the customer go.
test('at the end of the held time the page asks quickly again, once, so the customer is let go within seconds',async()=>{
 const f=await controllerFixture();await f.book();f.window().modal.ondismiss();await tick();
 for(let turn=0;turn<60;turn++)await f.poll();
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['check_status','contact_support']});
 f.setClock(now+900000);const over=f.statuses();
 for(let turn=0;turn<3;turn++)await f.poll();assert.equal(f.statuses()-over,3,'every 5 seconds from the end of the held time');
 assert.equal(f.shown().outcome,'checking_payment','never a new time before the server says so');
 for(let turn=3;turn<24+12;turn++)await f.poll();assert.equal(f.statuses()-over,24+2,'for two minutes, once');
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['choose_new_time']});
 for(let turn=0;turn<6;turn++)await f.poll();assert.equal(f.shown().outcome,'hold_ended');
 const ended=f.statuses();for(let turn=0;turn<12;turn++)await f.poll();assert.equal(f.statuses(),ended);
 await f.controller.restart();assert.deepEqual([f.shown().outcome,f.shown().credential],['',null]);f.controller.stop();
});

test('a page opened again after the held time finds the old booking, keeps asking and lets go of it',async()=>{
 const f=await controllerFixture({stored:true,overrides:{'/api/checkout/status':async({body})=>receipt(body.request_id,
  {appointment_state:'expired',hold_expires_at:iso(now-1000),next_actions:['check_status','contact_support']})}});
 assert.equal(f.shown().outcome,'checking_payment');const before=f.statuses();
 for(let turn=0;turn<3;turn++)await f.poll();assert.equal(f.statuses()-before,3);
 f.overrides['/api/checkout/status']=async({body})=>receipt(body.request_id,{appointment_state:'expired',next_actions:['choose_new_time']});
 await f.poll();assert.equal(f.shown().outcome,'hold_ended');const ended=f.statuses();await f.poll();assert.equal(f.statuses(),ended);
 await f.controller.restart();assert.equal(f.shown().credential,null);await f.book();assert.equal(f.windows.length,1,'and books anew');f.controller.stop();
});

test('a confirmed booking whose call is not ready yet is asked about for two minutes, as before',async()=>{
 const f=await controllerFixture({stored:true,overrides:{'/api/checkout/status':async({body})=>paid(body.request_id,{meeting_state:'preparing'})}});
 const first=f.statuses();for(let turn=0;turn<60;turn++)await f.poll();
 assert.deepEqual([f.shown().outcome,f.statuses()-first],['confirmed',24]);f.controller.stop();
});

test('what the page says about a payment, a day or a policy it could not read is in the page\'s language',async()=>{
 const f=await controllerFixture({language:'hi'});await f.book();
 f.setSubmit(async()=>{throw new RequestError('temporarily_unavailable',{status:503});});
 f.window().handler(signed);await tick();
 assert.equal(f.shown().error,messageFor({code:'payment_checking'},'hi'));assert.match(f.shown().error,/भुगतान/);f.controller.stop();
 const other=await controllerFixture({language:'hi'}),slow=async()=>{throw new RequestError('please_wait',{status:429,retryAfter:5});};
 other.overrides['/api/availability?service_id=consultation&day=2026-10-04&questions=1']=slow;
 other.controller.edit('day','2026-10-04');await tick();assert.equal(other.shown().error,messageFor({code:'please_wait'},'hi'));
 other.overrides['/api/booking-policy']=slow;other.controller.report('');await other.controller.loadPolicy();
 assert.equal(other.shown().error,messageFor({code:'please_wait'},'hi'));other.controller.stop();
 const codes=['contact_unavailable','payment_checking','hold_ended','promise_changed','please_wait','link_unavailable','lookup_expired'];
 for(const code of codes){
  const said=['en','hi','hi-Latn'].map(language=>messageFor({code},language));assert.equal(new Set(said).size,3,code);
  assert.match(said[1],/[\u0900-\u097f]/,code);assert.doesNotMatch(said[2],/[\u0900-\u097f]|\bnahi\b/,code);
 }
 assert.equal(messageFor({code:'contact_unavailable'}),'We cannot reach you this way on this number. Please check it, or choose another way.');
});

// ---- The format 3 module (a page that draws its own panel) ----
function own(){
 const engine=panel.createEngine();
 return {engine,booking:createFormat3Booking({installation_id:panel.INSTALLATION,environment:panel.ENVIRONMENT,storage:panel.memoryStorage(),fetcher:engine.fetcher})};
}
const credential={request_id:ID,secret:'r1.k2030.'+'A'.repeat(43)};
const refusedAs=code=>error=>error instanceof Format3Error && error.code===code;

test('resume and verify send the booking\'s own receipt key and answer checked facts',async()=>{
 const {engine,booking}=own();
 engine.next('/api/checkout/resume',panel.json(200,panel.launchAnswer(ID)),panel.json(200,{receipt:panel.receipt(ID,{payment_state:'pending'}),checkout:null,retry_after:15}));
 const again=await booking.resume(credential);
 assert.deepEqual([again.kind,again.launch.order_id,again.retry_after],['online','order_Synthetic01',null]);
 assert.equal(paymentOutcome(again.receipt,{opened:false,left:holdClock(again.receipt)}),'pay');
 const busy=await booking.resume(credential);assert.deepEqual([busy.launch,busy.retry_after,paymentOutcome(busy.receipt,{opened:false})],[null,15,'checking_payment']);
 engine.next('/api/checkout/verify-payment',panel.json(202,{receipt:panel.receipt(ID),verification:'pending'}),panel.json(200,{receipt:panel.paidReceipt(ID),verification:'checked'}));
 assert.equal(paymentOutcome(await booking.verify(credential,signed)),'checking_payment');
 assert.equal(paymentOutcome(await booking.verify(credential,signed)),'confirmed');
 const [resumed]=engine.sent('/api/checkout/resume'),[verified]=engine.sent('/api/checkout/verify-payment');
 assert.deepEqual(resumed.body,{request_id:ID});assert.deepEqual(verified.body,{request_id:ID,...signed});
 for(const request of [resumed,verified]){assert.equal(request.method,'POST');assert.equal(request.headers['x-booking-receipt'],credential.secret);assert.equal(allowedPath(request.path),true);}
 for(const path of ['/api/checkout/resume/','/api/checkout/verify-payment?x','/api/checkout/verify'])assert.equal(allowedPath(path),false);
});

test('resume and verify refuse a wrong credential or a wrong signed answer before anything is sent, and a wrong reply after',async()=>{
 const {engine,booking}=own();
 for(const wrong of [null,{},{request_id:'x',secret:'y'},{request_id:ID},{request_id:ID,secret:''}])for(const call of ['resume','verify','status'])
  await assert.rejects(booking[call](wrong,signed),refusedAs('invalid_request'));
 for(const change of [{razorpay_order_id:'bad'},{razorpay_payment_id:'bad'},{razorpay_signature:'bad'},{extra:1}])
  await assert.rejects(booking.verify(credential,{...signed,...change}),refusedAs('invalid_request'));
 await assert.rejects(booking.verify(credential),refusedAs('invalid_request'));assert.equal(engine.requests.length,0);
 engine.next('/api/checkout/verify-payment',panel.json(200,{verification:'checked'}),panel.refusal(403,'access_unavailable'),'network');
 for(const code of ['invalid_response','access_unavailable','temporarily_unavailable'])await assert.rejects(booking.verify(credential,signed),refusedAs(code));
});

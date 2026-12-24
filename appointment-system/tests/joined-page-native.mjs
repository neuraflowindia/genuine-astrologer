/** Test-only: the page of a website that uses everything of 2.0.0-rc.3 at once, made of the package's own browser modules
 * (format-3*.mjs, messages.mjs) over the real application, which `test_sql_joined_page.py` answers for on JSON lines. The
 * parent owns every answer; no network adapter or real provider is used. What the page would say is handed back at the end.
 */
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {createFormat3Booking,contactAnswer,contactChoice,contactField,feeBeforeChoice,meetingChoice,paymentChoice,paymentOutcome,
 routePromise,startWait,wayFee,websiteTime} from '../browser/booking/format-3.mjs';
import {createCodeLookup,createLinkLookup,takeLinkToken} from '../browser/booking/format-3-lookup.mjs';
import {cancelWords,cancelledWords,createCancel,refundWords} from '../browser/booking/format-3-cancel.mjs';
import {messageFor,wayName} from '../browser/booking/messages.mjs';

const lines=createInterface({input:process.stdin,crlfDelay:Infinity}),pending=new Map();let sequence=0;
lines.on('line',line=>{const value=JSON.parse(line),resolve=pending.get(value.id);pending.delete(value.id);resolve(value);});
const bridge=(path,options={})=>new Promise(resolve=>{
 const id=++sequence;pending.set(id,resolve);process.stdout.write(JSON.stringify({id,path,...options})+'\n');
});
const ask=async(path,options)=>(await bridge('test:'+path,options)).body;
const fetcher=async(path,init={})=>{
 const reply=await bridge(path,{...(init.body===undefined?{}:{body:JSON.parse(init.body)}),receipt:init.headers?.['X-Booking-Receipt'] ?? null});
 return new Response(JSON.stringify(reply.body),{status:reply.status,headers:{'content-type':'application/json'}});
};
const refused=async(promise,code)=>{
 const error=await promise.then(()=>null,error=>error);
 assert.equal(error?.code,code,String(error?.stack || 'nothing was refused'));return error;
};
const settings=await ask('settings'),{service_id,way,language,phone,picked,proof:by}=settings,said={};
const store=new Map(),storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
const booking=createFormat3Booking({installation_id:settings.installation_id,environment:settings.environment,storage,fetcher});

// ---- What the page opens with: the read, the ways and their fees. ----
const {read}=await (await fetcher('/api/booking-policy')).json();
const provider=read.providers.find(item=>item.services.some(service=>service.id===service_id));
const service=provider.services.find(item=>item.id===service_id),rule=read.site.contact_rule,{timezone}=read.site;
said.ways=meetingChoice(service);said.routes=paymentChoice(provider);said.before=feeBeforeChoice(service);said.fee=wayFee(service,way);

// ---- Free times: the page's own clock rule and the engine's free times name the same starts, to the minute. ----
const free=await booking.times({service_id,from:settings.from,days:4}),clock=free.days.at(-1).slots.map(slot=>websiteTime(slot.starts_at,timezone).slice(11));
assert.equal(free.days.at(-1).taken.length,0);assert.equal(new Set(clock).size,clock.length);
said.starts_a_day=clock.length;said.waits={};
const starts=new Map(free.days.flatMap(day=>day.slots.map(slot=>[websiteTime(slot.starts_at,timezone),slot.starts_at])));
const taken=new Set(free.days.flatMap(day=>day.taken.map(start=>websiteTime(start,timezone))));
for(const day of free.days.slice(0,-1))for(const time of clock){
 const start=day.date+'T'+time,wait=startWait(provider.timing,{starts_at:start+settings.offset,now:free.server_now,timezone});
 assert.equal(starts.has(start),wait===null && !taken.has(start),start+' '+JSON.stringify(wait)+' '+free.server_now);
 if(wait)said.waits[wait.reason]=(said.waits[wait.reason] || 0)+1;
}
const starts_at=starts.get(settings.start);assert.ok(starts_at,settings.start+' is not free');

// ---- The form: how this number is reached, what is refused and in which words. ----
said.reach=contactChoice(rule,way,phone,picked);
const form={full_name:'Synthetic Visitor',phone,email:'visitor@example.com',service_id,starts_at,questions:1,birth_date:'1990-04-12',
 birth_time:'06:30',birth_place:'Synthetic town',notes:'An invented question',promise:routePromise(service,provider.payment),
 booking_for:'self',language,meeting:way,...contactField(rule,way,phone,picked)};
await booking.context();
said.no_email=messageFor(await refused(booking.checkout({...form,email:null}),'invalid_details'),language);
if(way==='phone' && contactAnswer(rule,way,settings.abroad,'phone').code){
 said.unreachable=messageFor(await refused(booking.checkout({...form,phone:settings.abroad,contact_channel:'phone'}),'contact_unavailable'),language);
}
assert.equal(booking.inFlight(),null,'a refused form holds nothing');
if(settings.changed_fee){
 // The fee of this way is changed in the room while the form is open: the page draws the new one from the refusal alone.
 await ask('change-fee');
 const error=await refused(booking.checkout(form),'promise_changed');
 said.changed=[messageFor(error,language),wayFee(error.promise,way),feeBeforeChoice(error.promise)];form.promise=error.promiseDigest;
}

// ---- Checkout, payment, and what the page says of the way. ----
const answer=await booking.checkout(form);
assert.deepEqual([answer.kind,paymentOutcome(answer.receipt,{opened:false})],['online','pay']);
said.held=[answer.receipt.amount_paise,answer.launch.amount_paise,answer.receipt.meeting_mode,answer.receipt.contact_channel ?? null];
const receipt=await booking.verify(answer.credential,await ask('pay',{order:answer.launch.order_id}));
assert.equal(paymentOutcome(receipt),'confirmed');booking.settle(answer.credential);
said.name=wayName(receipt.meeting_mode,receipt.contact_channel,language);said.paid=receipt.captured_paise;

// ---- "My booking": by the link in the email, or by a one-time code. ----
const link=createLinkLookup({fetcher}),code=createCodeLookup({fetcher}),bar=[];
let proof,open;
if(by==='link'){
 const {hash}=await ask('emailed-link');
 const token=takeLinkToken({location:{hash,pathname:'/my-booking',search:''},history:{state:null,replaceState:(...values)=>bar.push(values)}});
 assert.deepEqual(bar,[[null,'','/my-booking']]);proof={token};open=()=>link.open(token);
}else{
 said.channel=(await code.start({phone,language,turnstile_token:'passed'})).channel;
 await code.check((await ask('emailed-code')).code);
 const {items}=await code.list();assert.deepEqual(items.map(item=>item.request_id),[receipt.request_id]);
 proof=code.proof(receipt.request_id);open=()=>code.detail(receipt.request_id);
}
let shown=await open();
assert.equal(shown.booking.request_id,receipt.request_id);assert.ok(shown.cancel,'the customer may cancel');
said.button=cancelWords(language).button;said.offer=refundWords(shown.cancel,language);

// ---- Cancelling, as things stand when the button is pressed. ----
const cancel=createCancel({fetcher}),press=()=>cancel.cancel(proof,{booking_revision:shown.booking.booking_revision,cancel:shown.cancel});
if(settings.before_cancel){
 await ask('before-cancel');
 if(settings.before_cancel==='closed'){
  await refused(press(),'cancel_closed');shown=await open();assert.equal(shown.cancel,undefined);said.closed=cancelWords(language).closed;
 }else{
  const now=await press();assert.equal(now.code,'cancel_changed');
  shown=await open();assert.deepEqual(shown.cancel,now.cancel);assert.equal(shown.booking.booking_revision,now.booking_revision);
  said.offer_now=refundWords(now.cancel,language);
 }
}
if(settings.before_cancel!=='closed'){
 said.done=cancelledWords(await press(),language);
 shown=await open();assert.deepEqual([shown.booking.appointment_state,shown.cancel],['cancelled',undefined]);
 await refused(cancel.cancel(proof,{booking_revision:shown.booking.booking_revision,cancel:{refund:'none',amount_paise:0,full_until:null,free_move:false}}),
  'cancel_closed');
}
await bridge('test:finished',{said,receipt});lines.close();

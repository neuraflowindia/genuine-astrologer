// 2.0.0-rc.3 (RD-203): a chat on WhatsApp, how an audio call reaches the customer, an email address asked of everyone, and
// a fee for each way, on the page (docs/format-3-booking.md, "How the customer is reached"). The shared cases
// (fixtures/ways-to-talk) are the ones SQL and Python answer; every person, number and fee is invented.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CHANNELS,contactRuleValid,contactAnswer,contactChoice,contactField} from '../browser/booking/format-3-contact.mjs';
import * as format3 from '../browser/booking/format-3.mjs';
import {messageFor,wayName,wayWords} from '../browser/booking/messages.mjs';
import {createBookingController} from '../browser/booking/controller.mjs';
import {createReceiptStore} from '../browser/booking/credentials.mjs';
import {createReceiptFacts,createReceiptFields} from '../browser/booking/receipt-fields.mjs';
import {pdfFacts,buildAppointmentPDF} from '../browser/booking/receipt-pdf.mjs';
import {createBookingAPI,format3Policy,checkedReceiptFacts,rejectedWithoutBooking3} from '../browser/booking/protocol.mjs';
import {RequestError} from '../browser/transport.mjs';
import {installation_id,epoch,now,starts,PROMISE,answer,service,provider,read,day,receipt,paid,launch,engine,refuse}
 from './booking-browser-format-3-fixture.mjs';

const shared=name=>JSON.parse(readFileSync(new URL('./fixtures/ways-to-talk/'+name,import.meta.url),'utf8'));
const ID='5d0b8b52-6d1a-4f0e-9c38-0d8f2b4f7a11';
const BOTH={phone:['phone_in','whatsapp']};
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
const only=(calls,path)=>calls.filter(call=>call.path===path);

test('the page answers every shared case as the engine does',()=>{
 const {cases}=shared('contact-channels.json');assert.ok(cases.length>=31);
 for(const {name,rule,way,number,asked,answer:expected} of cases){
  assert.deepEqual(contactAnswer(rule,way,number,asked),expected,name);
  // What the page shows first is what the engine takes when nothing is asked, and only its other channels are ever sent.
  if(asked===null && number && ['chat','phone'].includes(way))assert.equal(contactChoice(rule,way,number).channel,expected.channel ?? null,name);
  if(asked!==null && expected.channel!==undefined)
   assert.deepEqual(contactField(rule,way,number,asked),contactAnswer(rule,way,number).channel===asked?{}:{contact_channel:asked},name);
 }
 assert.deepEqual(contactAnswer(undefined,'phone','+919876543210'),{channel:null},'a website without a rule');
});

test('a rule the engine would not save is refused',()=>{
 for(const phone of [['whatsapp'],['phone'],['phone_in'],['phone','whatsapp'],['whatsapp','phone_in']])assert.equal(contactRuleValid({phone}),true,phone.join());
 for(const rule of [null,undefined,'phone',[],{},{phone:[]},{phone:'whatsapp'},{phone:['whatsapp','whatsapp']},{phone:['phone','phone_in']},
   {phone:['whatsapp','phone','phone_in']},{phone:['sms']},{phone:[null]},{phone:['whatsapp'],chat:['whatsapp']},{chat:['whatsapp']}])
  assert.equal(contactRuleValid(rule),false,JSON.stringify(rule));
 assert.ok(Object.isFrozen(CHANNELS));
});

test('what the page asks: a choice only where the number has one, the pick kept only while it fits',()=>{
 const ask=(...given)=>({...contactChoice(...given)});
 assert.deepEqual(ask(BOTH,'phone','+919876543210'),{channels:['phone','whatsapp'],channel:'phone',choose:true});
 assert.deepEqual(ask(BOTH,'phone','+919876543210','whatsapp'),{channels:['phone','whatsapp'],channel:'whatsapp',choose:true});
 assert.deepEqual(ask(BOTH,'phone','+12025550123'),{channels:['whatsapp'],channel:'whatsapp',choose:false});
 assert.deepEqual(ask(BOTH,'phone','+12025550123','phone'),{channels:['whatsapp'],channel:'whatsapp',choose:false},'a pick this number does not allow');
 assert.deepEqual(ask(BOTH,'phone'),{channels:['phone','whatsapp'],channel:'phone',choose:true},'nothing typed yet');
 assert.deepEqual(ask({phone:['phone_in']},'phone','+12025550123'),{channels:[],channel:null,choose:false},'this way cannot reach this number');
 assert.deepEqual(ask(null,'phone','+919876543210'),{channels:[],channel:null,choose:false});
 assert.deepEqual(ask(null,'chat'),{channels:['whatsapp'],channel:'whatsapp',choose:false});
 assert.deepEqual(ask(BOTH,'google_meet','+919876543210'),{channels:[],channel:null,choose:false});
 assert.ok(Object.isFrozen(contactChoice(BOTH,'phone')) && Object.isFrozen(contactChoice(BOTH,'phone').channels));
 assert.deepEqual(contactField(BOTH,'phone','+919876543210'),{});
 assert.deepEqual(contactField(BOTH,'phone','+12025550123','phone'),{});
 assert.deepEqual(contactField(null,'chat','+919876543210','whatsapp'),{});
 assert.deepEqual(contactField({phone:['phone_in']},'phone','+12025550123','phone'),{});
});

test('the words: the ways as the messages name them, and the two refusals, in the three languages',()=>{
 const {names}=shared('pack-words.json');
 for(const [language,ways] of Object.entries(names)){
  const {chat,whatsapp,phone,...rest}=wayWords(language);assert.deepEqual({chat,whatsapp,phone},ways,language);
  assert.deepEqual(Object.keys(rest).sort(),['ask','phone_number','whatsapp_number']);
  assert.deepEqual([wayName('chat','whatsapp',language),wayName('phone','whatsapp',language),wayName('phone','phone',language),wayName('phone',undefined,language)],
   [ways.chat,ways.whatsapp,ways.phone,ways.phone]);
  assert.equal(wayName('google_meet',undefined,language),'');
 }
 assert.deepEqual(wayWords('ta'),wayWords('en'));assert.equal(wayName('chat'),'WhatsApp chat');
 const missing=new RequestError('invalid_details',{status:422,fields:['email']}),misfit=new RequestError('contact_unavailable',{status:422});
 assert.equal(messageFor(misfit),'We cannot reach you this way on this number. Please check it, or choose another way.');
 assert.equal(messageFor(missing),'Please enter your email address.');
 for(const error of [misfit,missing])assert.equal(new Set(['en','hi','hi-Latn'].map(language=>messageFor(error,language))).size,3);
 assert.match(messageFor(missing,'hi'),/ईमेल/);assert.equal(messageFor(missing,'ta'),messageFor(missing));
 // Everything else keeps its one English message, in any language.
 const other=messageFor(new RequestError('no_such_code'));
 assert.equal(messageFor(new RequestError('invalid_details',{fields:['email','phone']})),other);
 assert.equal(messageFor(new RequestError('invalid_details')),other);assert.equal(messageFor({code:'invalid_details'}),other);assert.equal(messageFor(undefined,'hi'),other);
 assert.equal(messageFor(new RequestError('time_unavailable'),'hi'),messageFor(new RequestError('time_unavailable')));
});

test('a promise may carry the fees of its ways and the rule for its calls',()=>{
 const promise={provider_id:'asha',service_id:'asha-first',payment:'online',amount_paise:60000,maximum_questions:2,
  pricing_kind:'per_question',duration_minutes:45,cancellation:{rule:'talk',hours:null}};
 const meetings=['google_meet','phone','in_person','chat'];
 assert.ok(format3.checkedPromise({...promise,meetings}));
 assert.ok(format3.checkedPromise({...promise,meetings,fees:{chat:40000,in_person:90000},contact_rule:BOTH}));
 for(const wrong of [{fees:{chat:40000}},{meetings,fees:{}},{meetings,fees:{chat:0}},{meetings,fees:{video:1}},{meetings:['phone'],fees:{chat:40000}},
   {meetings,fees:{chat:2147483647}},{contact_rule:BOTH},{meetings:['chat'],contact_rule:BOTH},{meetings,contact_rule:{phone:['sms']}},{meetings,contact_rule:null},
   {meetings:[...meetings,'chat']},{meetings,reach:'whatsapp'}])
  assert.equal(format3.checkedPromise({...promise,...wrong}),false,JSON.stringify(wrong));
 // The helpers a page needs come from the one module it already imports.
 for(const name of ['wayFee','feeBeforeChoice','noticeBands','startWait','contactChoice','contactField','contactAnswer'])assert.equal(typeof format3[name],'function',name);
 assert.equal(format3.wayFee({...promise,meetings,fees:{chat:40000}},'chat',2),80000);
});

test('a receipt names the channel only beside a chat or a call, and never a number',()=>{
 const checked=changes=>format3.checkedReceipt3(paid(ID,{meeting_state:'not_created',...changes}),ID);
 assert.equal(checked({meeting_mode:'chat',contact_channel:'whatsapp'}).contact_channel,'whatsapp');
 assert.equal(checked({meeting_mode:'phone',contact_channel:'phone'}).contact_channel,'phone');
 assert.equal(checked({meeting_mode:'phone',contact_channel:'whatsapp'}).contact_channel,'whatsapp');
 for(const meeting_mode of ['phone','chat'])assert.ok(!('contact_channel' in checked({meeting_mode})),'an erased or older booking names none');
 for(const wrong of [{meeting_mode:'chat',contact_channel:'phone'},{meeting_mode:'google_meet',contact_channel:'whatsapp'},{meeting_mode:'phone',contact_channel:null},
   {meeting_mode:'phone',contact_channel:'sms'},{meeting_mode:'video'}])assert.throws(()=>checked(wrong),{code:'invalid_response'},JSON.stringify(wrong));
 const facts=paid(ID,{meeting_mode:'phone',contact_channel:'whatsapp',phone:'+919876543210'});delete facts.customer_message_code;delete facts.next_actions;
 const looked=checkedReceiptFacts(facts,ID);assert.equal(looked.contact_channel,'whatsapp');assert.ok(!JSON.stringify(looked).includes('+919876543210'),'nothing the contract does not name passes');
});

test('the saved receipt says how, not on which number; a call made before keeps its words',()=>{
 const React={Fragment:'fragment',createElement:(tag,props,...children)=>typeof tag==='function'?tag({...props,children}):({tag,props,children})};
 const render=createReceiptFacts(React);
 // Each fact as "label: value", in the order it is drawn.
 const facts=(changes,stale=false)=>{const out=[];const walk=node=>{if(Array.isArray(node))return node.forEach(walk);if(!node || typeof node!=='object')return;
  if(node.tag==='div' && node.children.length===2 && node.children[0]?.tag==='dt')out.push(node.children[0].children[0]+': '+JSON.stringify(node.children[1].children[0]));else walk(node.children);};
  walk(render({receipt:paid(ID,changes),stale}));return out;};
 assert.ok(facts({meeting_mode:'chat',contact_channel:'whatsapp'}).includes('How: "WhatsApp chat"'));
 assert.ok(facts({meeting_mode:'chat'}).includes('How: "WhatsApp chat"'));
 assert.ok(facts({meeting_mode:'phone',contact_channel:'whatsapp'}).includes('How: "WhatsApp call"'));
 assert.ok(facts({meeting_mode:'phone',contact_channel:'phone'}).includes('How: "Phone call"'));
 assert.ok(facts({meeting_mode:'phone'}).includes('Call: "You will be called on your mobile number at the booked time."'));
 assert.ok(facts({meeting_mode:'chat',contact_channel:'whatsapp'},true).some(line=>line.startsWith('How: "Refresh')));
});

test('a booking made before the move keeps its own words and actions on the same receipt',async()=>{
 // A small stand-in for React: what is kept between two drawings, and the effects run at once.
 let slot=0;const kept=[],state=initial=>{const at=slot++;if(!(at in kept))kept[at]=initial;return [kept[at],value=>{kept[at]=value;}];};
 const React={Fragment:'fragment',useRef:value=>state({current:value})[0],useState:state,useEffect:run=>{run();},useId:()=>'id',useSyncExternalStore:(_s,get)=>get(),
  createElement:(tag,props,...children)=>typeof tag==='function'?tag({...props,children}):({tag,props:props || {},children})};
 const old=(changes={})=>({request_id:ID,appointment_state:'confirmed',order_state:'ready',payment_state:'captured',service_name:'Consultation',currency:'INR',
  timezone:'Asia/Kolkata',amount_paise:210000,captured_paise:210000,refunded_paise:0,starts_at:starts,ends_at:'2026-10-03T06:30:00+00:00',server_now:new Date(now).toISOString(),
  hold_expires_at:new Date(now+900000).toISOString(),next_actions:['check_status'],meeting_state:'preparing',meet_url:null,booking_revision:1,meeting_mode:'google_meet',
  acknowledgement_state:'delivered',meeting_email_state:'pending',email_copy:{operation_id:null,booking_revision:null,state:'not_requested',has_booking_email:false,target_hint:null,
   next_request_at:null,remaining_requests:3,can_request:true,blocked_reason:null},...changes});
 const flow={state:{credential:{request_id:ID,secret:'s'},receipt:old()},updateReceipt:value=>value},calls=[];
 const Fields=createReceiptFields(React,{browser:{api:async path=>{calls.push(path);throw Error('Synthetic loss');},product:{getSnapshot:()=>({enabled:true,verified:true,checking:false,
  activation_epoch:epoch}),subscribe:()=>()=>{}}},brand:'Synthetic practice',loadPDF:async()=>{throw Error('unused');}});
 let tree;const draw=(receipt=flow.state.receipt,props={})=>{flow.state.receipt=receipt;slot=0;tree=Fields({flow,...props});return JSON.stringify(tree);};
 const buttons=()=>{const found=[];const walk=node=>{if(Array.isArray(node))node.forEach(walk);else if(node && typeof node==='object'){if(node.tag==='button')found.push(node);walk(node.children);}};walk(tree);return found;};
 let text=draw();for(const value of ['Your appointment is confirmed','Your meeting link is being prepared.','Download appointment PDF','Email appointment details','No copy requested'])assert.ok(text.includes(value),value);
 assert.ok(!text.includes('"How"'),'an old booking has no way to name');
 buttons()[1].props.onClick();text=draw();assert.ok(text.includes('Email address for this copy') && text.includes('Send email copy'));
 buttons()[1].props.onClick();buttons()[0].props.onClick();await settle();assert.deepEqual([...new Set(calls)],['/api/checkout/status']);
 for(const [changes,line] of [[{meeting_mode:'internal'},'Contact the practice for the meeting arrangements.'],[{meeting_state:'needs_attention'},'Your meeting link needs attention.'],
   [{meeting_state:'ready',meet_url:'https://meet.google.com/abc-defg-hij'},'Open Google Meet'],[{appointment_state:'held'},'Meeting details are available after confirmation.'],
   [{email_copy:{...old().email_copy,state:'pending',can_request:false,blocked_reason:'quota',target_hint:'c***@example.test'}},'The daily limit of three copies'],
   [{booking_revision:null},'Check the latest booking status'],[{facts_version:2,resource_id:'doctor-a',resource_name:'Doctor A',payment_method:'at_clinic',amount_due_paise:210000,
    meeting_mode:'in_person',display_duration:false,location:{name:'Synthetic clinic',address:'1 Test Road',maps_url:'https://maps.example.test/clinic'}},'Amount to pay at the clinic']])
  assert.ok(draw(old(changes)).includes(line),line);
 assert.ok(draw(old(),{showTitle:false}).includes('Saved appointment details'));
 for(const [mode,line] of [['in_person','current clinic location'],['google_meet','current meeting link']])
  assert.ok(JSON.stringify(createReceiptFacts(React)({receipt:old({meeting_mode:mode}),stale:true})).includes(line));
 slot=0;flow.state.receipt=null;assert.equal(Fields({flow}),null);
});

test('the document names a chat or a call instead of waiting for a link',async()=>{
 const drawn=[],font={getCharacterSet:()=>Array.from({length:10000},(_,i)=>i),widthOfTextAtSize:(s,n)=>s.length*n*.5};
 const load=async()=>({PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>({drawText:value=>drawn.push(value),node:{set(){}}}),
  context:{register:x=>x,obj:x=>x},save:async()=>new Uint8Array([1])})},PDFName:{of:x=>x},PDFString:{of:x=>x},fontkit:{},fontBytes:new Uint8Array([1])});
 const facts=changes=>{const value=paid(ID,{meeting_state:'not_created',...changes});delete value.customer_message_code;delete value.next_actions;return value;};
 for(const [changes,line] of [[{meeting_mode:'chat',contact_channel:'whatsapp'},'How: WhatsApp chat'],[{meeting_mode:'phone',contact_channel:'whatsapp'},'How: WhatsApp call'],[{meeting_mode:'phone'},'How: Phone call']]){
  drawn.length=0;await buildAppointmentPDF(facts(changes),{brand:'Synthetic practice',load});
  assert.ok(drawn.includes(line),line);assert.ok(!drawn.some(text=>/link/i.test(text)));
 }
 const plain=facts({meeting_mode:'phone'});assert.equal(pdfFacts({...plain,contact_channel:undefined}),pdfFacts(plain));
 assert.notEqual(pdfFacts({...plain,contact_channel:'whatsapp'}),pdfFacts({...plain,contact_channel:'phone'}));
});

function panel(refusal){
 const sent=[],store=new Map(),storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
 const {fetcher}=engine({'/api/booking-policy':()=>({...answer(),read:read()}),'/api/checkout':({body})=>{sent.push(body);return refusal;}});
 return {sent,store,booking:format3.createFormat3Booking({installation_id,environment:'test',storage,fetcher})};
}
const FORM={full_name:'Synthetic Visitor',phone:'+919876543210',email:null,service_id:'consultation',starts_at:starts,questions:1,promise:PROMISE,booking_for:'self',language:'en'};

test('the format 3 module sends the picked channel, and a refusal of it leaves nothing saved',async()=>{
 const f=panel(refuse(422,'contact_unavailable'));
 await assert.rejects(f.booking.checkout({...FORM,meeting:'phone',contact_channel:'whatsapp'}),{code:'contact_unavailable',status:422});
 assert.equal(f.sent[0].contact_channel,'whatsapp');assert.equal(f.store.size,0);
 await assert.rejects(f.booking.checkout({...FORM,meeting:'chat'}),{code:'contact_unavailable'});assert.ok(!('contact_channel' in f.sent[1]));
 for(const contact_channel of ['sms','',null,1])
  await assert.rejects(f.booking.checkout({...FORM,contact_channel}),error=>error.code==='invalid_request' && error.fields.includes('contact_channel'));
 assert.equal(f.sent.length,2);
});

const WAYS=['google_meet','phone','chat'].map(kind=>({kind,bookable:true}));
const ways=(site={},changes={})=>read({site,providers:[provider('kavya',{services:[service('consultation',{meetings:WAYS,...changes})]})]});

test('the policy keeps the new settings only while the website sets them, and refuses what it cannot trust',()=>{
 const plain=format3Policy(answer(),read()),set=format3Policy(answer(),ways({contact_rule:BOTH,email_required:true},{fees:{chat:150000}}));
 for(const key of ['contact_rule','email_required','notice_bands'])assert.ok(!(key in plain.policy),key);
 assert.ok(!('fees' in plain.policy.services[0]));
 assert.deepEqual(Object.keys(set.policy).filter(key=>!(key in plain.policy)).sort(),['contact_rule','email_required']);
 assert.deepEqual([set.policy.contact_rule,set.policy.email_required,set.policy.services[0].fees],[BOTH,true,{chat:150000}]);
 assert.deepEqual(set.policy.services[0].meetings.map(item=>item.kind),['google_meet','phone','chat']);
 for(const body of [ways({contact_rule:{phone:[]}}),ways({contact_rule:null}),ways({email_required:false}),ways({email_required:'yes'}),ways({},{fees:{}}),
   ways({},{fees:{in_person:1000}}),ways({},{meetings:undefined,fees:{chat:1000}}),ways({},{meetings:[...WAYS,...WAYS]}),ways({},{meetings:[{kind:'sms',bookable:true}]})])
  assert.throws(()=>format3Policy(answer(),body),{code:'invalid_response'});
});

async function website({body,checkout,status,language}={}){
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 const scripted=engine({'/api/booking-policy':()=>structuredClone({...answer(),read:body}),'/api/checkout-context':()=>({ready:true}),
  '/api/availability':({path})=>{const asked=new URL(path,'https://fixture.invalid').searchParams;
   return day({service_id:asked.get('service_id'),day:asked.get('day'),questions:Number(asked.get('questions'))});},
  '/api/checkout':({body:sent})=>checkout?.(sent) ?? launch(sent.request_id),'/api/checkout/status':({body:sent})=>status?.(sent.request_id) ?? receipt(sent.request_id)});
 let poll,callbacks;
 const product={enabled:true,verified:true,checking:false,retained_on_epoch:epoch,foreground_revision:0,activation_epoch:epoch};
 const controller=createBookingController({api:createBookingAPI({fetcher:scripted.fetcher,language}),receipts:createReceiptStore({installation_id,environment:'test'}),
  storage:()=>storage,environment:'test',clock:()=>now,payment:{load:async()=>{},open:(_launch,given)=>{callbacks=given;return()=>{};},rememberAndSubmit:async c=>({receipt:status(c.request_id)})},
  product:{getSnapshot:()=>product,subscribe:()=>()=>{}},interval:fn=>{poll=fn;return 1;},clearInterval:()=>{},documentObject:{visibilityState:'visible'}});
 controller.start();await settle();
 const state=()=>controller.getSnapshot();
 return {controller,state,calls:scripted.calls,poll:()=>poll(),paid:()=>callbacks.onSuccess({}),
  sent:()=>only(scripted.calls,'/api/checkout').map(call=>call.body),
  draft:(details={})=>{for(const [name,value] of Object.entries({full_name:'Synthetic Visitor',phone:'9876543210',...details}))controller.details(name,value);
   controller.edit('slot',state().slots[0]);controller.acknowledge(true);}};
}

test('a website that sets none of it: the state has nothing to ask and the request is as before',async()=>{
 const f=await website({body:read()});
 try{
  assert.deepEqual([f.state().contact,f.state().fee,f.state().contact_channel],[null,null,'']);
  f.controller.edit('contact_channel','whatsapp');assert.equal(f.state().contact_channel,'');
  f.draft();await f.controller.checkout();
  assert.deepEqual(Object.keys(f.sent()[0]).sort(),['birth_date','birth_place','birth_time','booking_for','email','full_name','language',
   'normalization_version','notes','phone','promise','questions','request_id','service_id','starts_at']);
 }finally{f.controller.stop();}
 // A call without a rule asks nothing either.
 const call=await website({body:ways()});
 try{call.controller.edit('meeting','phone');assert.equal(call.state().contact,null);call.draft();await call.controller.checkout();
  assert.equal(call.sent()[0].meeting,'phone');assert.ok(!('contact_channel' in call.sent()[0]));}finally{call.controller.stop();}
});

test('a call: the first channel is sent as nothing, another as its name, and a new way or an unfit number forgets it',async()=>{
 const f=await website({body:ways({contact_rule:BOTH})});
 try{
  assert.equal(f.state().contact,null,'no way chosen yet');
  f.controller.edit('meeting','phone');assert.deepEqual({...f.state().contact},{channels:['phone','whatsapp'],channel:'phone',choose:true});
  f.draft();f.controller.edit('contact_channel','phone');assert.equal(f.state().ack,true,'already so');
  f.controller.edit('contact_channel','sms');assert.equal(f.state().contact_channel,'');
  f.controller.edit('contact_channel','whatsapp');assert.deepEqual([f.state().contact.channel,f.state().ack],['whatsapp',false]);
  f.controller.details('country','1');f.controller.details('phone','2025550123');
  assert.deepEqual({...f.state().contact},{channels:['whatsapp'],channel:'whatsapp',choose:false});
  f.controller.details('country','other');f.controller.details('phone','');assert.equal(f.state().contact.choose,true);
  f.controller.edit('meeting','chat');assert.deepEqual([f.state().contact_channel,f.state().contact.channel],['','whatsapp']);
  f.controller.edit('meeting','google_meet');assert.equal(f.state().contact,null);
  f.controller.edit('meeting','phone');assert.equal(f.state().contact.channel,'phone');
  f.controller.details('country','91');f.controller.edit('contact_channel','whatsapp');f.draft();await f.controller.checkout();
  assert.deepEqual([f.sent()[0].meeting,f.sent()[0].contact_channel,f.sent()[0].phone],['phone','whatsapp','+919876543210']);
 }finally{f.controller.stop();}
 const first=await website({body:ways({contact_rule:BOTH})});
 try{first.controller.edit('meeting','phone');first.draft();await first.controller.checkout();assert.ok(!('contact_channel' in first.sent()[0]));}finally{first.controller.stop();}
});

test('a number the way cannot reach, and a missing email address, are said before anything is sent',async()=>{
 const f=await website({body:ways({contact_rule:{phone:['phone_in']},email_required:true},{names:{hi:'परामर्श',en:'Consultation'}}),language:'hi'});
 try{
  f.controller.edit('meeting','phone');f.draft();await f.controller.checkout();
  assert.equal(f.state().error,messageFor({code:'invalid_details',fields:['email']},'hi'));
  f.draft({email:'visitor@example.net',country:'44',phone:'2079460000'});await f.controller.checkout();
  assert.equal(f.state().error,messageFor({code:'contact_unavailable'},'hi'));
  f.controller.edit('meeting','chat');f.draft({phone:' '});await f.controller.checkout();
  assert.equal(f.state().error,messageFor({code:'contact_unavailable'},'hi'),'a chat needs a number');
  assert.deepEqual([f.sent().length,only(f.calls,'/api/checkout-context').length,f.state().credential],[0,0,null]);
  f.draft({country:'91',phone:'98765 43210'});await f.controller.checkout();
  assert.deepEqual([f.sent()[0].meeting,f.sent()[0].phone,f.sent()[0].email],['chat','+919876543210','visitor@example.net']);
 }finally{f.controller.stop();}
});

test('the engine\'s own refusal of the channel or the email reads the policy again and is still said',async()=>{
 for(const [code,extra] of [['contact_unavailable',{}],['invalid_details',{fields:['email']}]]){
  const f=await website({body:ways({contact_rule:BOTH}),checkout:()=>({status:422,body:{code,message:'Synthetic refusal.',...extra}})});
  try{
   f.controller.edit('meeting','phone');f.draft();await f.controller.checkout();
   assert.deepEqual([f.state().credential,f.state().phase,f.state().error],[null,'draft',messageFor({code,...extra})]);
   assert.equal(only(f.calls,'/api/booking-policy').length,2,code);
  }finally{f.controller.stop();}
 }
 assert.equal(rejectedWithoutBooking3(new RequestError('contact_unavailable',{status:422}),true),true);
});

test('the fee follows the way: the lowest before one is chosen, then its own',async()=>{
 const f=await website({body:ways({},{pricing:{kind:'per_question',amount_paise:210000,maximum_questions:3},fees:{chat:150000}})});
 try{
  assert.deepEqual({...f.state().fee},{amount_paise:150000,from:true});
  f.controller.edit('meeting','chat');assert.deepEqual({...f.state().fee},{amount_paise:150000,from:false});
  f.controller.edit('questions',2);await settle();assert.equal(f.state().fee.amount_paise,300000);
  f.controller.edit('meeting','phone');assert.equal(f.state().fee.amount_paise,420000);
 }finally{f.controller.stop();}
 const one=await website({body:ways({},{meetings:[{kind:'chat',bookable:true}],fees:{chat:150000}})});
 try{assert.deepEqual({...one.state().fee},{amount_paise:150000,from:false});assert.equal(one.state().contact.channel,'whatsapp');}finally{one.controller.stop();}
});

test('a chat, paid and confirmed, has no link to wait for, so the automatic checks stop',async()=>{
 const f=await website({body:ways(),status:id=>paid(id,{meeting_mode:'chat',meeting_state:'not_created',contact_channel:'whatsapp'})});
 try{
  f.controller.edit('meeting','chat');f.draft();await f.controller.checkout();await f.paid();await f.controller.check();
  assert.deepEqual([f.state().receipt.meeting_mode,f.state().receipt.contact_channel],['chat','whatsapp']);
  const before=f.calls.length;f.poll();await settle();assert.equal(f.calls.length,before);
 }finally{f.controller.stop();}
});

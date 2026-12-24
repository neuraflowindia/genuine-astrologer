/** Settings format 3: the customer cancels a booking by themselves (POST /api/booking/cancel; docs/format-3-lookup.md,
 * "Cancelling a booking"). Offered only for a booking whose answer carries `cancel` (format-3-lookup.mjs: the private link
 * and the one-time code, never a name and a number). The page shows what that says, sends back exactly what it showed, and
 * the engine cancels that or nothing. One instance per open booking. */
import {createTransport} from '../transport.mjs';
import {money} from '../display-formatting.mjs';
import {Format3Error,HEX64,canonical,exactly,format3Error,frozen,integer,need,uuid} from './format-3.mjs';
import {LINK_TOKEN,checkedCancelled,checkedOffer} from './format-3-lookup.mjs';
export {Format3Error};

/** This module's exact paths (passed to createTransport). */
export const allowedPath=path=>path==='/api/booking/cancel' || path==='/api/checkout-context';
// These say what became of the operation. After anything else (a lost answer, a wait, a new page context) the same one is
// sent again, so a cancel that was saved is answered as done and never as something new.
const SETTLED=new Set(['cancel_closed','request_conflict','invalid_request']);
const text=value=>typeof value==='string';

/** {token} (takeLinkToken) or {grant, request_id} (createCodeLookup's proof), nothing else. */
const isProof=value=>(exactly(value,['token']) && text(value.token) && LINK_TOKEN.test(value.token))
 || (exactly(value,['grant','request_id']) && text(value.grant) && HEX64.test(value.grant) && uuid(value.request_id));
/** A refused answer's facts, kept by the transport: only what is true now, when that is why nothing was cancelled. */
function changed(data){
 if(data.code!=='cancel_changed')return null;
 need(exactly(data,['code','cancel','booking_revision']) && integer(data.booking_revision,1));
 return frozen({code:'cancel_changed',cancel:checkedOffer(data.cancel),booking_revision:data.booking_revision});
}

export function createCancel({fetcher=globalThis.fetch,cryptoSource=globalThis.crypto}={}){
 if(typeof fetcher!=='function' || typeof cryptoSource?.randomUUID!=='function')throw new Format3Error('invalid_configuration');
 const request=createTransport({allowed:allowedPath,fetcher,timeout:30000});
 let pending=null;   // {id, identity} until its outcome is known

 async function send(body,signal){
  try{return await request('/api/booking/cancel',{body,signal,kept:changed});}
  catch(error){
   // A page opened from the private link has no page context yet: it gets one, once. A code's grant belongs to the context
   // it was asked for in, so without that one the code is over.
   if(error.code!=='context_expired')throw error;
   if(!body.token)throw new Format3Error('lookup_expired',{status:error.status});
   await request('/api/checkout-context',{body:{},signal});
   return request('/api/booking/cancel',{body,signal,kept:changed});
  }
 }

 return Object.freeze({
  /** `proof`: {token} or {grant, request_id}; `shown`: the booking's `booking_revision` and the `cancel` the page shows.
   * → {code: 'cancelled', revision, refund, amount_paise, email} (`email`: a confirmation goes to the customer), or
   * {code: 'cancel_changed', cancel, booking_revision}: nothing was cancelled; read the booking again (its time may be
   * another one now), show it and ask again. Everything else is a Format3Error: `cancel_closed` (it cannot be cancelled,
   * or already is), `link_unavailable`, `lookup_expired`, `booking_not_found`, `please_wait`, `temporarily_unavailable`
   * (press again: nothing is ever cancelled twice). */
  async cancel(proof,{booking_revision,cancel}={},signal){
   if(!isProof(proof) || !integer(booking_revision,1,2147483646))throw new Format3Error('invalid_request');
   const {refund,amount_paise}=checkedOffer(cancel);
   const body={...proof,revision:booking_revision,refund,amount_paise},identity=canonical(body);
   if(pending?.identity!==identity)pending={id:cryptoSource.randomUUID(),identity};
   if(!uuid(pending.id))throw new Format3Error('invalid_configuration');
   const operation=pending;
   const settled=answer=>{if(pending===operation)pending=null;return answer;};
   try{
    const data=await send({operation_id:operation.id,...body},signal);
    need(exactly(data,['code','revision','refund','amount_paise','email']) && data.code==='cancelled'
     && integer(data.revision,2) && data.refund===refund && data.amount_paise===amount_paise && typeof data.email==='boolean');
    return settled(frozen({...data}));
   }catch(error){
    if(error.facts)return settled(error.facts);
    if(SETTLED.has(error.code))settled();
    throw format3Error(error);
   }
  },
 });
}

const words={
 en:{button:'Cancel booking',ask:'Cancel this booking?',confirm:'Yes, cancel',keep:'Keep my booking',
  full:amount=>'You will get '+amount+' back.',returned:'Your payment was already returned.',none:'You will not get your money back.',
  move:'You can still move it to another time, once. Please contact us.',talk:'We will talk to you about your payment.',
  done:'Your booking is cancelled.',email:'We are sending you an email.',changed:'Your booking has changed. Please check it again.',
  closed:'This booking can no longer be cancelled here. Please contact us.',again:'We are not sure it was cancelled. Please press again.'},
 hi:{button:'बुकिंग रद्द करें',ask:'यह बुकिंग रद्द करें?',confirm:'हाँ, रद्द करें',keep:'बुकिंग रहने दें',
  full:amount=>'आपको '+amount+' वापस मिलेंगे।',returned:'आपका भुगतान पहले ही लौटाया जा चुका है।',none:'आपको पैसे वापस नहीं मिलेंगे।',
  move:'आप इसका समय अभी भी एक बार बदल सकते हैं। कृपया हमसे संपर्क करें।',talk:'भुगतान के बारे में हम आपसे बात करेंगे।',
  done:'आपकी बुकिंग रद्द हो गई है।',email:'हम आपको ईमेल भेज रहे हैं।',changed:'आपकी बुकिंग में बदलाव हुआ है। कृपया फिर से देखें।',
  closed:'यह बुकिंग अब यहाँ रद्द नहीं हो सकती। कृपया हमसे संपर्क करें।',again:'पक्का नहीं है कि बुकिंग रद्द हुई या नहीं। कृपया फिर से दबाएँ।'},
 'hi-Latn':{button:'Booking cancel karein',ask:'Yeh booking cancel karein?',confirm:'Haan, cancel karein',keep:'Booking rehne dein',
  full:amount=>'Aapko '+amount+' wapas milenge.',returned:'Aapka payment pehle hi lautaya ja chuka hai.',none:'Aapko paise wapas nahin milenge.',
  move:'Aap iska samay ab bhi ek baar badal sakte hain. Kripya humse sampark karein.',talk:'Payment ke baare mein hum aapse baat karenge.',
  done:'Aapki booking cancel ho gayi hai.',email:'Hum aapko email bhej rahe hain.',changed:'Aapki booking mein badlav hua hai. Kripya phir se dekhein.',
  closed:'Yeh booking ab yahan cancel nahin ho sakti. Kripya humse sampark karein.',again:'Pakka nahin hai ki booking cancel hui ya nahin. Kripya phir se dabayein.'},
};
/** The words of the buttons and the outcomes: `button`, `ask`, `confirm`, `keep`, `done`, `changed`, `closed`, `again`
 * (`temporarily_unavailable`). `language`: the page's; one without words here is said in English. */
export const cancelWords=(language='en')=>{
 const {button,ask,confirm,keep,done,changed:now,closed,again}=words[language] || words.en;
 return Object.freeze({button,ask,confirm,keep,done,changed:now,closed,again});
};
/** What the customer reads about the money before pressing: '' when nothing was paid. With the free move left it says so
 * too; the page shows how to reach the website beside it. */
export function refundWords(offer,language='en'){
 const {refund,amount_paise,free_move}=checkedOffer(offer),own=words[language] || words.en;
 if(refund==='full')return amount_paise?own.full(money(amount_paise)):own.returned;
 if(refund==='none')return own.none+(free_move?' '+own.move:'');
 return refund==='talk'?own.talk:'';
}
/** What the customer reads about the money in a booking that is cancelled (the opened booking's `cancelled`): '' when there
 * is nothing to say. */
export function cancelledMoneyWords(cancelled,language='en'){
 return refundWords({...checkedCancelled(cancelled),full_until:null,free_move:false},language);
}
/** What the customer reads once it is cancelled (createCancel's answer). */
export function cancelledWords(done,language='en'){
 const own=words[language] || words.en;
 return [own.done,cancelledMoneyWords({refund:done.refund,amount_paise:done.amount_paise},language),
  ...(done.email?[own.email]:[])].filter(Boolean).join(' ');
}

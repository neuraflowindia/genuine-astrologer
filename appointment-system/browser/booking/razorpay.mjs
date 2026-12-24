import {RequestError} from '../transport.mjs';
import {PAYMENT_SECONDS,phone} from './format-3.mjs';

export function createRazorpay({name,description,color,windowObject=globalThis.window,documentObject=globalThis.document,
 setTimer=globalThis.setTimeout,clearTimer=globalThis.clearTimeout}){
 if(typeof name!=='string' || !name || name.length>150 || typeof description!=='string' || description.length>200
  || !/^#[a-fA-F0-9]{6}$/.test(color))throw new RequestError('invalid_configuration');
 let loading;
 function load(){
  if(typeof windowObject.Razorpay==='function')return Promise.resolve();if(loading)return loading;
  const pending=new Promise((resolve,reject)=>{
   const script=documentObject.createElement('script');let settled=false,timer;
   const finish=success=>{if(settled)return;settled=true;clearTimer(timer);script.onload=null;script.onerror=null;
    if(success)resolve();else{script.remove();reject(new RequestError('payment_unavailable'));}};
   script.src='https://checkout.razorpay.com/v1/checkout.js';script.async=true;
   timer=setTimer(()=>finish(false),20000);script.onerror=()=>finish(false);script.onload=()=>finish(typeof windowObject.Razorpay==='function');
   try{documentObject.head.append(script);}catch{finish(false);}
  });loading=pending;
  const release=()=>{if(loading===pending)loading=undefined;};void pending.then(release,release);return pending;
 }
 /** What Razorpay's own fields start with: the booking's number (+ and the country code) and address, each only when it
  * has the form Razorpay documents, so a wrong one is left for the customer to type. */
 function prefill({phone:number,email}={}){
  const contact=typeof number==='string'?number.replace(/[\s()-]/g,''):'';
  const values={...(phone(contact)?{contact}:{}),...(typeof email==='string' && email.length<=254 && /^[^\s@]+@[^\s@]+$/.test(email)?{email}:{})};
  return Object.keys(values).length?{prefill:values}:{};
 }
 /** `contact`: {phone, email} of the booking. `left`: the held time's clock (`holdClock`), read as the window opens: its
  * whole seconds become the window's own time limit, and under PAYMENT_SECONDS nothing opens (`hold_ended`). */
 function open(checkout,{onSuccess,onClose,contact,left}){
  let finished=false,closed=false,timer;
  const seconds=left?.();
  if(left && !(seconds>=PAYMENT_SECONDS))throw new RequestError('hold_ended');
  const dismissed=()=>{clearTimer(timer);if(!finished && !closed){closed=true;onClose();}};
  let payment;try{payment=new windowObject.Razorpay({key:checkout.key_id,order_id:checkout.order_id,amount:checkout.amount_paise,
   currency:checkout.currency,name,description,theme:{color},...prefill(contact),...(left?{timeout:seconds}:{}),
   ...(checkout.email_optional===true?{hidden:{email:true}}:{}),handler(result){
    if(finished)return;finished=true;clearTimer(timer);void onSuccess({razorpay_order_id:result.razorpay_order_id,
     razorpay_payment_id:result.razorpay_payment_id,razorpay_signature:result.razorpay_signature});
   },modal:{ondismiss:dismissed}});
   payment.open();}catch{throw new RequestError('payment_unavailable');}
  // Razorpay's page does not promise a dismissal when its time limit ends the window: the page is told all the same.
  if(left)timer=setTimer(dismissed,(seconds+5)*1000);
  // Closing the UI must not discard a signed success delivered after navigation.
  return()=>{clearTimer(timer);if(!closed){closed=true;payment.close();}};
 }
 return Object.freeze({load,open});
}

/** Settings format 3: what a chosen way of talking costs (docs/format-3-payments.md, "A fee for each way").
 * A service may carry `fees`, its own fee for some of its ways; a way not named costs the service's fee. The functions
 * take a service of the public read or a promise (the one a `promise_changed` answer brings, so the page redraws from
 * it alone). All amounts are paise. No request, no window, no storage, no wording: the website writes "from" itself. */
import {RequestError} from '../transport.mjs';

const LARGEST=2147483647;
const paise=value=>Number.isSafeInteger(value) && value>=1 && value<=LARGEST;
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const refuse=()=>{throw new RequestError('invalid_response');};

/** Whether `fees` may stand beside these ways (`kinds`, a list of words): one or more of them, each with a whole
 * amount that stays within the largest payment when `maximum` questions are asked. */
export function feesValid(fees,kinds,maximum=1){
 return object(fees) && Array.isArray(kinds) && Object.keys(fees).length>0
  && Object.entries(fees).every(([kind,amount])=>kinds.includes(kind) && paise(amount) && amount*maximum<=LARGEST);
}

/** The price of a read's service or of a promise, checked: {amount, kind, maximum, ways, open, fees}. `ways`: null when
 * it names none (it then offers the website's one way); `open`: the ways that can be chosen now. */
function priced(source){
 if(!object(source))refuse();
 const read=object(source.pricing);
 const {kind,amount_paise:amount,maximum_questions:maximum}=read?source.pricing
  :{kind:source.pricing_kind,amount_paise:source.amount_paise,maximum_questions:source.maximum_questions};
 if(!['fixed','per_question'].includes(kind) || !paise(amount) || !Number.isSafeInteger(maximum) || maximum<1 || maximum>10)refuse();
 let ways=null,open=null;
 if(source.meetings!==undefined){
  if(!Array.isArray(source.meetings) || !source.meetings.length)refuse();
  ways=source.meetings.map(item=>read?item?.kind:item);
  open=read?source.meetings.filter(item=>item?.bookable===true).map(item=>item.kind):ways;
 }
 if(source.fees!==undefined && !feesValid(source.fees,ways,maximum))refuse();
 return {amount,kind,maximum,ways,open,fees:source.fees || {}};
}

const own=(fees,way)=>Object.prototype.hasOwnProperty.call(fees,way);

/** What the customer pays for `way` and `questions`: the same number the checkout books, the payment asks and the
 * receipt shows. `way` may be left out only when there is no choice of way. */
export function wayFee(source,way,questions=1){
 const {amount,kind,maximum,ways,fees}=priced(source);
 const chosen=way===undefined && ways?.length===1?ways[0]:way;
 if((ways?!ways.includes(chosen):chosen!==undefined) || !Number.isSafeInteger(questions) || questions<1
  || questions>(kind==='fixed'?1:maximum))throw new RequestError('invalid_request');
 return (own(fees,chosen)?fees[chosen]:amount)*questions;
}

/** The fee to show before a way is chosen: {amount_paise, from}. The lowest of the ways that can be chosen now (of all
 * when none can), for one question; `from`: they differ, so the page says "from". */
export function feeBeforeChoice(source){
 const {amount,ways,open,fees}=priced(source);
 const amounts=(open?.length?open:ways || []).map(way=>own(fees,way)?fees[way]:amount);
 const lowest=amounts.length?Math.min(...amounts):amount;
 return Object.freeze({amount_paise:lowest,from:amounts.some(value=>value!==lowest)});
}

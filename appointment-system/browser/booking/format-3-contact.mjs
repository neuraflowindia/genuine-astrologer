/** Settings format 3: how a chosen way of talking reaches the customer (docs/format-3-booking.md, "How the customer is
 * reached"). Pure functions of the public read's `site.contact_rule` (or a promise's), the way and the number: nothing is
 * sent, nothing is stored, no wording (messages.mjs has the words). The engine judges every booking again with the same
 * rule (contact_channel_answer, 085); the shared cases are tests/fixtures/ways-to-talk/contact-channels.json. */

/** How a customer can be reached, in the engine's words. */
export const CHANNELS=Object.freeze(['whatsapp','phone']);
// The rule's values: a call on WhatsApp, an ordinary call, an ordinary call to an Indian number only.
const VALUES=['whatsapp','phone','phone_in'];
const channelOf=value=>value==='whatsapp'?'whatsapp':'phone';

/** Whether a website's `contact_rule` is one the engine saves: exactly {phone: [...]}, one or two different values, the
 * two ordinary calls never together. */
export function contactRuleValid(rule){
 if(rule===null || typeof rule!=='object' || Array.isArray(rule) || Object.keys(rule).join()!=='phone')return false;
 const list=rule.phone;
 return Array.isArray(list) && list.length>=1 && list.length<=2 && list.every(value=>VALUES.includes(value))
  && new Set(list.map(channelOf)).size===list.length;
}

/** The engine's own answer: {channel: 'whatsapp' | 'phone' | null} or {code: 'contact_unavailable'}. `rule`: null when
 * the website has none; `asked`: the channel the checkout would name, null for none. */
export function contactAnswer(rule,way,number,asked=null){
 const refused={code:'contact_unavailable'};
 if(way==='chat')return number && (asked===null || asked==='whatsapp')?{channel:'whatsapp'}:refused;
 if(way!=='phone' || !rule)return asked===null?{channel:null}:refused;
 const value=number?rule.phone.find(item=>(item!=='phone_in' || number.startsWith('+91')) && (asked===null || channelOf(item)===asked)):undefined;
 return value===undefined?refused:{channel:channelOf(value)};
}

/** What the page asks for a way: {channels, channel, choose}. `channels`: how this number can be reached, the first one
 * unless the customer picks another; `channel`: the one that counts now (`picked` while the number allows it);
 * `choose`: there is something to choose. `number`: with its country code (`+91…`; what is typed so far will do); '' for
 * none yet, which shows every channel of the rule. Empty `channels` with a number: this way cannot reach it; without a
 * rule, a call names no channel. */
export function contactChoice(rule,way,number='',picked=''){
 const channels=way==='chat'?['whatsapp']:way==='phone' && rule
  ?rule.phone.filter(value=>value!=='phone_in' || !number || number.startsWith('+91')).map(channelOf):[];
 return Object.freeze({channels:Object.freeze(channels),channel:channels.includes(picked)?picked:channels[0] || null,choose:channels.length>1});
}

/** What the checkout sends of it: {contact_channel} only when the customer picked another channel than the first. */
export function contactField(rule,way,number,picked=''){
 const {channels,channel}=contactChoice(rule,way,number,picked);
 return channel && channel!==channels[0]?{contact_channel:channel}:{};
}

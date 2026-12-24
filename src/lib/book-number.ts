/* book-number.ts — the number Book asks for, by the way to talk and the number's own country. How a call can reach a
   number is the booking system's rule (`contact_rule`), judged by its own browser module: the page keeps none. */
import { contactChoice } from '../../appointment-system/browser/booking/format-3-contact.mjs';
import { callName, type Channel } from './call-name.ts';
import type { ContactRule } from './settings-source.ts';

export interface NumberField {
  /** "WhatsApp number" */
  label: string;
  /** the two small choices under the number, the one already chosen first; none while there is nothing to choose */
  choices: { value: Channel; label: string }[];
  /** how the number is reached now: the pick while the number allows it, else the first; null while no rule says it */
  channel: Channel | null;
  /** false: this way cannot reach a number of that country */
  reachable: boolean;
}

/** The number as far as it is typed, with its country code: "+91 98…" → "+9198…"; the code alone while none is typed. */
export function numberSoFar(typed: string, code: string): string {
  const digits = typed.replace(/\D/g, '');
  if (typed.trim().startsWith('+')) return `+${digits}`;
  return digits.startsWith('00') ? `+${digits.slice(2)}` : `+${code}${digits}`;
}

/** The number as the visitor reads it back: "+91 98123 45678"; one from another country as it was typed, always with a
    "+" and its code. `whole`: the same number as it is sent ("+447911123456"). */
export function numberText(typed: string, code: string, whole: string): string {
  if (/^\+91\d{10}$/.test(whole)) return `+91 ${whole.slice(3, 8)} ${whole.slice(8)}`;
  if (!whole) return typed;
  return typed.startsWith('+') ? typed : /^0\s*0/.test(typed) ? typed.replace(/^0\s*0\s*/, '+') : `+${code} ${typed}`;
}

/** What the number's box says and offers for a way (`kind`: the booking system's word for it). `whatsapp`: Vinay writes on
    WhatsApp, so the number of a video call is asked for there too. */
export function numberField(rule: ContactRule | null, kind: string, number: string, picked: string, whatsapp = true): NumberField {
  const choice = contactChoice(rule, kind, number, picked);
  const channels = choice.channels as readonly Channel[];
  const onWhatsApp = kind === 'phone' ? channels.length === 1 && channels[0] === 'whatsapp' : kind === 'chat' || whatsapp;
  return {
    label: onWhatsApp ? 'WhatsApp number' : kind === 'phone' ? 'Phone number' : 'Mobile number',
    choices: choice.choose ? channels.map((value) => ({ value, label: callName(value) })) : [],
    channel: choice.channel as Channel | null,
    reachable: kind !== 'phone' || rule === null || channels.length > 0,
  };
}

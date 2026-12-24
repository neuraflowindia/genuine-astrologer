/* book-promise.ts — the terms of a booking when they changed while the visitor was booking: the booking system refuses the
   old ones and sends the promise that counts now (`promise_changed`), and Book draws the review again from it alone. */
import { feeBeforeChoice, wayFee } from '../../appointment-system/browser/booking/format-3-fees.mjs';
import { feeText, minutesShort, minutesText, rupees } from './format.ts';
import type { ContactRule } from './settings-source.ts';

export interface BookingPromise {
  payment: 'online' | 'direct';
  duration_minutes: number;
  cancellation: { rule: string; hours: number | null };
  /** direct only: the booking is proved by a code sent to the number */
  phone_code?: boolean;
  /** the ways the reading is offered, in the booking system's words */
  meetings?: string[];
  fees?: Record<string, number>;
  contact_rule?: ContactRule;
}

/** The members of the page's own reading and terms that the promise replaces. `ways`: the ways the page knows; one the
    promise no longer names cannot be chosen any more. */
export function changedTerms(promise: BookingPromise, digest: string, ways: readonly { key: string; kind: string }[]) {
  const before = feeBeforeChoice(promise);
  const named = ways.filter((w) => promise.meetings?.includes(w.kind));
  return {
    reading: {
      promise: digest,
      fee: feeText(before.amount_paise / 100, before.from),
      fees: before.from ? Object.fromEntries(named.map((w) => [w.key, rupees(wayFee(promise, w.kind) / 100)])) : null,
      minutes: promise.duration_minutes,
      length: minutesText(promise.duration_minutes),
      length_short: minutesShort(promise.duration_minutes),
    },
    /** null: the reading names no ways of its own, so none is gone */
    formats: promise.meetings ? named.map((w) => w.key) : null,
    terms: {
      online: promise.payment === 'online',
      code: promise.phone_code === true,
      cancellation: promise.cancellation,
      contactRule: promise.contact_rule ?? null,
    },
  };
}

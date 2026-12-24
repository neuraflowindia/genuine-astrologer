/* cancellation.ts — what a customer who cancels gets back, in the pages' words (Booking and cancellations, Terms and
   Book). The rule is the booking system's own (the read's `cancellation`: a word and a number of hours); a page never
   says one of its own. "talk", which the system also sends while nothing is paid online, and a rule this file does not
   know have no words: the pages then only say how to reach Vinay. What one booking gives back is in my-booking.ts. */
import { NBSP, noticeText } from './format.ts';

/** How soon money goes back (Booking and cancellations, and My booking once a paid booking is cancelled). */
export const REFUND_TIME = `within 7${NBSP}working days`;

export interface CancelRule {
  rule: string;
  hours: number | null;
}

export interface CancelRuleWords {
  /** the rule in one or two sentences */
  short: string;
  /** the whole rule, one line for each case */
  cases: { when: string; what: string }[];
}

const KEPT = 'the fee is not returned';

export function cancelRuleWords(given: CancelRule | null): CancelRuleWords | null {
  if (!given?.hours) return null;
  const ahead = noticeText(given.hours * 60);
  const inTime = { when: `${ahead} or more before your reading:`, what: 'you get the full fee back, or a new time if you prefer.' };
  switch (given.rule) {
    case 'refund_then_move':
      return {
        short: `Full refund up to ${ahead} before your reading. After that, you can move it once, free.`,
        cases: [
          inTime,
          { when: 'Later than that:', what: `${KEPT}, but you can move your reading to a new time once, free, any time before it starts.` },
          { when: 'After that free move:', what: `${KEPT}.` },
        ],
      };
    case 'free_until':
      return { short: `Cancel ${ahead} or more before your reading and you get the full fee back. Later, ${KEPT}.`, cases: [inTime, { when: 'Later than that:', what: `${KEPT}.` }] };
    case 'one_change': {
      const move = `You can move your reading to a new time once, free, up to ${ahead} before it starts.`;
      return { short: `${move} If you cancel, ${KEPT}.`, cases: [{ when: 'A new time:', what: `once, free, up to ${ahead} before your reading.` }, { when: 'If you cancel:', what: `${KEPT}.` }] };
    }
    default:
      return null;
  }
}

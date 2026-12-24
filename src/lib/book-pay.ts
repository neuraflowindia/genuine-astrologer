/* book-pay.ts — paying online on Book, from the held time to the booking (the booking package's docs/format-3-browser.md,
   "Where a payment stands"). It opens Razorpay's window, tells the system what the window handed over, asks again while a
   payment may still arrive, and says in one state at a time what the page shows (`show`). What a receipt means is the
   package's own `paymentOutcome`; nothing here decides that a payment went through, and a second window opens only after
   the system has asked Razorpay that nothing is being paid (`resume`).

   After a closed window the page asks every 5 seconds for 2 minutes, then every 30 seconds for about half an hour; once the
   held time has run out it does so again, once: an unpaid time is let go about half a minute later, and the visitor can
   choose again. */
import { holdClock, paymentOutcome } from '../../appointment-system/browser/booking/format-3.mjs';

export interface Credential {
  request_id: string;
  secret: string;
}
/** The receipt's facts used here; the last screen draws from the rest. */
export interface Receipt {
  appointment_state: string;
  payment_state: string;
  booking_number: string;
  service_name: string;
  ends_at: string;
  hold_expires_at: string | null;
  server_now: string;
  captured_paise: number;
  [fact: string]: unknown;
}
export interface Answer {
  credential: Credential;
  receipt: Receipt;
  launch: object | null;
  retry_after: number | null;
}
export type Signed = Record<string, string>;
export interface PaymentWindow {
  load(): Promise<void>;
  open(launch: object, options: { contact: Contact; left: () => number; onSuccess(signed: Signed): void; onClose(): void }): unknown;
}
export type Contact = { phone?: string; email?: string };

export type PayState =
  /** the payment window is being got ready */
  | { at: 'opening' }
  /** it stands open */
  | { at: 'open' }
  /** a payment was made or may still arrive; `minutes` left of the held time, 0 once there is nothing to continue */
  | { at: 'checking'; number: string; minutes: number }
  /** the time is held and nothing is being paid: the window did not open */
  | { at: 'unpaid'; number: string; minutes: number }
  /** the held time has run out and no payment is known; one made in time may still arrive. `long`: it should have been let
      go by now */
  | { at: 'late'; number: string; long: boolean }
  | { at: 'booked'; receipt: Receipt }
  /** the time is free again, or the booking was cancelled; `paid`: money came for it */
  | { at: 'ended'; paid: boolean };

export interface PaymentParts {
  booking: {
    status(c: Credential): Promise<Receipt>;
    resume(c: Credential): Promise<Answer>;
    verify(c: Credential, signed: Signed): Promise<Receipt>;
    settle(c: Credential): void;
  };
  /** Razorpay's window for one booking, named by its reading */
  windowFor(reading: string): PaymentWindow;
  show(state: PayState): void;
  later?: (fn: () => void, ms: number) => unknown;
  cancel?: (timer: unknown) => void;
}

const SOON = 5_000;
const LATER = 30_000;
const SOON_ASKS = 24;
const ALL_ASKS = 84;
/** How often "Continue to payment" asks again by itself while the system has nothing to open yet. */
const TRIES = 4;
/** How long it waits when the system was only busy with that very order. */
const MOMENT = 3_000;

const codeOf = (e: unknown): string => (e as { code?: string } | null)?.code ?? '';
/** The time was let go, and the system knows of no payment for it. */
const unheard = (r: Receipt): boolean => r.appointment_state === 'expired' && ['unobserved', 'failed_observed'].includes(r.payment_state);
/** No answer, or one that hides the outcome: worth sending the same again. */
const unknown = (e: unknown): boolean => {
  const status = (e as { status?: number } | null)?.status ?? 0;
  return status === 0 || status === 429 || status >= 500;
};

export function createPayment({ booking, windowFor, show, later = (fn, ms) => setTimeout(fn, ms), cancel = (t) => clearTimeout(t as number) }: PaymentParts) {
  let credential: Credential | null = null;
  let receipt: Receipt;
  let left: () => number;
  let contact: Contact = {};
  let paying: PaymentWindow | null = null;
  /** a payment window may have been opened since the system last said that nothing is being paid */
  let opened = true;
  /** what Razorpay's window handed over, until the system has taken it */
  let signed: Signed | null = null;
  let timer: unknown;
  let asks = 0;
  /** the asking began again at the end of the held time */
  let renewed = false;
  /** each new step makes the answers of the one before it count for nothing */
  let turn = 0;

  const step = (): number => { cancel(timer); return ++turn; };
  const take = (next: Receipt): void => { receipt = next; left = holdClock(next) as () => number; };
  const wait = (fn: () => void, ms: number): void => { timer = later(fn, ms); };

  /** The browser forgets the booking on its way: its outcome is known. */
  function forget(kept: Credential): void {
    step();
    credential = null;
    signed = null;
    try { booking.settle(kept); } catch { /* another booking is kept under this browser */ }
  }
  function over(state: PayState): void {
    forget(credential as Credential);
    show(state);
  }
  const ended = (): void => over({ at: 'ended', paid: receipt.captured_paise > 0 });

  /** Shows what the receipt says; true while the outcome is still open. */
  function draw(): boolean {
    const word = paymentOutcome(receipt, { opened, left }) as string;
    if (word === 'confirmed') over({ at: 'booked', receipt });
    else if (word === 'cancelled' || word === 'hold_ended') ended();
    else if (!signed && unheard(receipt)) {
      show({ at: 'late', number: receipt.booking_number, long: renewed && asks >= SOON_ASKS });
      return true;
    } else {
      const seconds = receipt.appointment_state === 'held' && !signed ? left() : 0;
      show({ at: word === 'pay' ? 'unpaid' : 'checking', number: receipt.booking_number, minutes: seconds > 0 ? Math.ceil(seconds / 60) : 0 });
      return true;
    }
    return false;
  }

  /** Asks the system from time to time; what the window handed over is sent again until it was taken. */
  function watch(): void {
    if (!renewed && !(left() > 0)) {
      renewed = true;
      asks = 0;
    }
    if (asks >= ALL_ASKS) return;
    const mine = turn;
    wait(() => { void ask(mine); }, asks++ < SOON_ASKS ? SOON : LATER);
  }
  async function ask(mine: number): Promise<void> {
    const kept = credential as Credential;
    try {
      const next = signed ? await booking.verify(kept, signed) : await booking.status(kept);
      if (mine !== turn) return;
      signed = null;
      take(next);
    } catch (e) {
      if (mine !== turn) return;
      if (codeOf(e) === 'access_unavailable') return ended();
      if (!unknown(e)) signed = null;
    }
    if (draw()) watch();
  }
  function follow(): void {
    asks = 0;
    if (draw()) watch();
  }

  function openWindow(launch: object): void {
    const mine = step();
    const kept = credential as Credential;
    opened = true;
    try {
      (paying as PaymentWindow).open(launch, {
        contact,
        left,
        onSuccess(result) {
          if (credential !== kept) { booking.verify(kept, result).catch(() => { /* Razorpay tells the system too */ }); return; }
          signed = result;
          asks = 0;
          const now = step();
          draw();
          void ask(now);
        },
        onClose() { if (mine === turn) follow(); },
      });
      show({ at: 'open' });
    } catch {                             // nothing was opened: too little of the held time is left, or the window failed
      opened = false;
      follow();
    }
  }

  /** The system's answer to a checkout or a resume: a window to open, or a little later, or the end. */
  function go(answer: Answer, tries: number): void {
    take(answer.receipt);
    const mine = step();
    if (answer.launch) return openWindow(answer.launch);
    const word = paymentOutcome(receipt, { opened, left }) as string;
    // the order is ready, but the system's own worker held it at that moment: it lets go within seconds
    const busy = word === 'pay' && !!answer.retry_after;
    if ((word !== 'checking_payment' && !busy) || receipt.appointment_state !== 'held' || tries >= TRIES) return follow();
    show({ at: 'opening' });
    wait(() => { if (mine === turn) void resume(tries + 1); }, busy ? MOMENT : (answer.retry_after ?? 5) * 1000);
  }
  async function resume(tries: number): Promise<void> {
    const mine = step();
    show({ at: 'opening' });
    try {
      paying ??= windowFor(receipt.service_name);
      await paying.load();
      const answer = await booking.resume(credential as Credential);
      if (mine === turn) go(answer, tries);
    } catch (e) {
      if (mine !== turn) return;
      if (codeOf(e) === 'access_unavailable') ended();
      else follow();
    }
  }

  return {
    /** Before the checkout, so that nothing is held while Razorpay cannot be reached. */
    ready(reading: string): Promise<void> {
      paying = windowFor(reading);
      return paying.load();
    },
    /** After a checkout that is paid online. */
    start(answer: Answer, who: Contact): void {
      credential = answer.credential;
      contact = who;
      signed = null;
      renewed = false;
      opened = false;
      go(answer, 0);
    },
    /** "Continue to payment" */
    again(): void {
      if (credential) void resume(0);
    },
    /** A booking this browser has on its way (a reload, another tab): `taken` when the page now shows it, `free` when
        nothing stands under it any more, `unknown` when the system could not say. */
    async pick(kept: Credential): Promise<'taken' | 'free' | 'unknown'> {
      const mine = step();
      let found: Receipt;
      try {
        found = await booking.status(kept);
      } catch (e) {
        if (codeOf(e) !== 'access_unavailable') return 'unknown';
        forget(kept);
        return 'free';
      }
      if (mine !== turn) return 'unknown';
      credential = kept;
      opened = true;
      signed = null;
      renewed = false;
      paying = null;
      contact = {};
      take(found);
      const word = paymentOutcome(receipt, { opened, left }) as string;
      const past = word === 'confirmed' && Date.parse(found.ends_at) <= Date.parse(found.server_now);
      if (past || word === 'cancelled' || word === 'hold_ended') {
        forget(kept);
        return 'free';
      }
      follow();
      return 'taken';
    },
  };
}

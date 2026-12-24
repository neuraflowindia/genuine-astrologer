/* book-client.ts — the Book page's link to the booking system (bundled into the site's own scripts by Astro; the
   booking package's browser modules are never published as files of their own). It reads the page's booking block
   (#bk-booking: the installation id, its environment and Cloudflare's site key, all public) and hands
   public/js/page-book.js one object, window.GABooking:
     booking        createFormat3Booking: free times (a range and one day), checkout, status, the kept credential
     phoneCode()    a new createPhoneCode, for the mobile code step (only while the booking system asks for the code)
     turnstile()    a promise of Cloudflare's token for one action, from a widget drawn in the given place
     payment(show)  paying online (src/lib/book-pay.ts); Razorpay's own script is loaded only when a payment is due
     and the page's own tested parts: the number a way needs and how it is read back (src/lib/book-number.ts), the hours
     that need a longer notice (book-times.ts), changed terms (book-promise.ts), the review (book-review.ts), the checkout
     form and its note (book-request.ts), the lines that follow the booking and the calendar file (book-words.ts)
   then sends `gabooking:ready`. The browser keeps nothing the visitor typed: the checkout credential only. */
import { numberField, numberSoFar, numberText } from '../lib/book-number.ts';
import { createPayment, type PaymentParts } from '../lib/book-pay.ts';
import { changedTerms } from '../lib/book-promise.ts';
import { birthText, checkoutForm, notesOf } from '../lib/book-request.ts';
import { reviewRows } from '../lib/book-review.ts';
import { lateNotice, nightHours, partOf } from '../lib/book-times.ts';
import { calendarFile, cancelLine, nextLine, PAID_TO_VINAY } from '../lib/book-words.ts';
import { callName } from '../lib/call-name.ts';
import { bookingNumber, rupees } from '../lib/format.ts';
import { createFormat3Booking, createPhoneCode, createRazorpay } from './booking-package.ts';
import { turnstileToken } from './turnstile.ts';

declare global {
  interface Window {
    GABooking?: unknown;
  }
}

/** Razorpay's window carries the website's name and its indigo (--primary, css/tokens.css), as #rrggbb. */
const WINDOW = { name: 'Genuine Astrologer', color: '#26386B' };

const block = document.getElementById('bk-booking');
if (block) {
  const cfg = JSON.parse(block.textContent || '{}') as { installation_id: string; environment: string; turnstile_site_key: string };
  let storage: Storage | { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  try {
    storage = window.localStorage;
  } catch {
    const m = new Map<string, string>();
    storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
  }
  const booking = createFormat3Booking({ installation_id: cfg.installation_id, environment: cfg.environment, storage });
  window.GABooking = {
    booking,
    phoneCode: () => createPhoneCode({}),
    turnstile: (where: HTMLElement, action: string) => turnstileToken(cfg.turnstile_site_key, where, action),
    payment: (show: PaymentParts['show']) =>
      createPayment({ booking, windowFor: (reading) => createRazorpay({ ...WINDOW, description: reading }), show }),
    numberField,
    numberSoFar,
    numberText,
    callName,
    lateNotice,
    nightHours,
    partOf,
    changedTerms,
    birthText,
    reviewRows,
    checkoutForm,
    notesOf,
    cancelLine,
    PAID_TO_VINAY,
    nextLine,
    calendarFile,
    bookingNumber,
    rupees,
  };
  document.dispatchEvent(new CustomEvent('gabooking:ready'));
}

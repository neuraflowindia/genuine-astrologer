/* booking-package.ts — the parts of the booking package's browser modules that Book hands to its page script, with the
   types this website relies on (their contracts: the package's docs/format-3-browser.md and docs/format-3-payments.md).
   The modules are plain JavaScript; their own inferred types are too loose to check calls against, so they are named here
   once, as the contracts describe them. My booking's own part is in my-booking-package.ts. */
import * as booking from '../../appointment-system/browser/booking/format-3.mjs';
import * as phone from '../../appointment-system/browser/booking/format-3-phone-code.mjs';
import * as window3 from '../../appointment-system/browser/booking/razorpay.mjs';
import type { PaymentParts, PaymentWindow } from '../lib/book-pay.ts';

export const createFormat3Booking = booking.createFormat3Booking as unknown as (options: {
  installation_id: string;
  environment: string;
  storage: unknown;
}) => PaymentParts['booking'];
export const createPhoneCode = phone.createPhoneCode as unknown as (options: Record<string, never>) => unknown;
export const createRazorpay = window3.createRazorpay as unknown as (options: { name: string; description: string; color: string }) => PaymentWindow;

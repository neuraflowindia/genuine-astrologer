/* my-booking-package.ts — the parts of the booking package's browser modules that My booking (src/scripts/my-booking.ts)
   uses: the three ways to open a booking (the private link, the one-time code, the name and number) and cancelling it.
   The modules are plain JavaScript; what this page relies on is named here once, as the package's
   docs/format-3-lookup.md describes it. */
import * as cancelling from '../../appointment-system/browser/booking/format-3-cancel.mjs';
import * as lookup from '../../appointment-system/browser/booking/format-3-lookup.mjs';
import { createTransport } from '../../appointment-system/browser/transport.mjs';
import type { CancelledMoney, CancelOffer, LookupRow, Receipt } from '../lib/my-booking.ts';

export interface Page {
  server_now: string;
  items: readonly LookupRow[];
  cursor: string | null;
}
/** One booking; `cancel` stands beside it only while the customer can cancel it by themselves, `cancelled` once it is
    cancelled and the booking system can say what comes back. */
export interface Opened {
  booking: Receipt;
  cancel?: CancelOffer;
  cancelled?: CancelledMoney;
}
/** The same for a lookup by number: null when nothing matches. */
export type Found = Opened | { booking: null };
export interface Sent {
  channel: 'sms' | 'email';
  resend_at: string;
}
export interface Identity {
  full_name: string;
  phone: string;
}
export type Proof = { token: string } | { grant: string; request_id: string };
export type CancelAnswer =
  | { code: 'cancelled'; revision: number; refund: CancelOffer['refund']; amount_paise: number; email: boolean }
  | { code: 'cancel_changed'; cancel: CancelOffer; booking_revision: number };

/** The private link's token, once: read from the address and taken off it at once. */
export const takeLinkToken = lookup.takeLinkToken as unknown as () => string | null;
export const createLinkLookup = lookup.createLinkLookup as unknown as () => { open(token: string): Promise<Opened> };

export const createCodeLookup = lookup.createCodeLookup as unknown as () => {
  start(ask: { phone: string; language: 'en'; turnstile_token: string }): Promise<Sent>;
  resend(): Promise<Sent>;
  check(code: string): Promise<unknown>;
  list(cursor?: string | null): Promise<Page>;
  detail(id: string): Promise<Found>;
  proof(id: string): Proof;
  reset(): void;
};

export const createNameLookup = lookup.createLookup as unknown as () => {
  list(who: Identity, cursor?: string | null): Promise<Page>;
  detail(who: Identity, id: string): Promise<Found>;
};

/** One for each open booking, kept for every press: pressing again after a lost answer never cancels twice. */
export const createCancel = cancelling.createCancel as unknown as () => {
  cancel(proof: Proof, shown: { booking_revision: number; cancel: CancelOffer }): Promise<CancelAnswer>;
};

const CONTEXT = '/api/checkout-context';
const transport = createTransport as unknown as (options: { allowed: (path: string) => boolean }) => (path: string, options: { body: object }) => Promise<unknown>;
const context = transport({ allowed: (path) => path === CONTEXT });
/** The page's own context cookie, which a one-time code belongs to. */
export const pageContext = (): Promise<unknown> => context(CONTEXT, { body: {} });

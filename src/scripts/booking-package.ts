/* booking-package.ts — the booking package's browser modules, with the types this website relies on (their contracts:
   the package's docs/format-3-browser.md and docs/format-3-lookup.md). The modules are plain JavaScript; their own
   inferred types are too loose to check calls against, so they are named here once, as the contracts describe them. */
import * as booking from '../../appointment-system/browser/booking/format-3.mjs';
import * as phone from '../../appointment-system/browser/booking/format-3-phone-code.mjs';
import * as lookup from '../../appointment-system/browser/booking/format-3-lookup.mjs';

export interface Format3ErrorShape extends Error {
  code: string;
  status: number;
  retryAfter: number;
  fields: string[];
}
type Identity = { full_name: string; phone: string };

export const Format3Error = booking.Format3Error as unknown as new (code: string) => Format3ErrorShape;
export const createFormat3Booking = booking.createFormat3Booking as unknown as (options: {
  installation_id: string;
  environment: string;
  storage: unknown;
}) => unknown;
export const createPhoneCode = phone.createPhoneCode as unknown as (options: Record<string, never>) => unknown;
export const createLookup = lookup.createLookup as unknown as (options: Record<string, never>) => {
  list(identity: Identity, cursor?: string | null): Promise<{ server_now: string; items: unknown[]; cursor: string | null }>;
  detail(identity: Identity, request_id: string): Promise<{ server_now: string | null; booking: Record<string, unknown> | null }>;
};

/* contact-package.ts — the parts of the booking package's browser modules that Contact (src/scripts/contact-form.ts) uses: the
   general contact message, its steps and its private reference. The modules are plain JavaScript; what this page relies on
   is named here once. */
import { createEnquiryController } from '../../appointment-system/browser/enquiry/controller.mjs';
import { createEnquiryStore } from '../../appointment-system/browser/enquiry/credentials.mjs';
import { createEnquiryAPI } from '../../appointment-system/browser/enquiry/protocol.mjs';
import type { LetterRequest, LetterState } from '../lib/contact-form.ts';

export interface State extends LetterState {
  busy: boolean;
  /** what can be sent again after a lost answer; null while nothing has to be */
  retry: 'start' | 'status' | 'resend' | null;
  resendWait: number;
}
export interface Letters {
  getSnapshot(): State;
  subscribe(listener: () => void): () => void;
  start(): () => void;
  submit(letter: LetterRequest): Promise<unknown>;
  verify(code: string): Promise<unknown>;
  resend(): Promise<unknown>;
  retryRequest(): Promise<unknown>;
}
interface Store {
  read(storage: Storage): object | null;
  clear(storage: Storage, reference: object): void;
}

/** The letter being sent from this tab. `forget`: lets go of its reference, so that the next one starts anew; the unconfirmed
    one is never delivered. The reference alone is kept in the tab's own storage, never the words or the code. */
export function createLetters(installation_id: string, environment: string): { open(): Letters; forget(): void } {
  const store = createEnquiryStore({ installation_id, environment, channel: 'contact' }) as unknown as Store;
  const api = createEnquiryAPI({});
  const storage = () => window.sessionStorage;
  return {
    open: () => (createEnquiryController as unknown as (parts: object) => Letters)({ api, receipts: store, storage }),
    forget: () => {
      const kept = store.read(storage());
      if (kept) store.clear(storage(), kept);
    },
  };
}

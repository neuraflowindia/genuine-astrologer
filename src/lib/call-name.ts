/* call-name.ts — an audio call has one name on every page: how it reaches the number, once that is known. */
export type Channel = 'phone' | 'whatsapp';

const NAMES: Record<Channel, string> = { phone: 'Phone call', whatsapp: 'WhatsApp call' };

export function callName(channel: Channel | null | undefined): string {
  return (channel && NAMES[channel]) || 'Audio call';
}

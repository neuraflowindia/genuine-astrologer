/* Paying online on Book (src/lib/book-pay.ts) against a pretend booking system and a pretend payment window: what the
   page shows at each moment, when it asks again, and that a second window never opens before the system has said that
   nothing is being paid. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Answer, createPayment, type Credential, type PaymentWindow, type PayState, type Receipt, type Signed } from '../src/lib/book-pay.ts';

const KEPT: Credential = { request_id: '7f0c', secret: 's' };
const NOW = Date.parse('2026-12-24T06:30:00Z');
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();
const receipt = (more: Partial<Receipt> = {}): Receipt => ({
  appointment_state: 'held', payment_state: 'unobserved', order_state: 'ready', next_actions: ['resume_payment'], booking_number: '12345678',
  service_name: 'Birth chart', ends_at: at(86_400), hold_expires_at: at(600), server_now: at(0), captured_paise: 0, ...more,
});
const CONFIRMED = receipt({ appointment_state: 'confirmed', payment_state: 'captured', hold_expires_at: null, next_actions: [], captured_paise: 150_000 });
const ENDED = receipt({ appointment_state: 'expired', next_actions: ['choose_new_time'] });
const LAUNCH = { order_id: 'order_1' };
const SIGNED: Signed = { razorpay_payment_id: 'pay_1' };
const answer = (more: Partial<Answer> = {}): Answer => ({ credential: KEPT, receipt: receipt(), launch: LAUNCH, retry_after: null, ...more });
const refusal = (code: string, status: number) => Object.assign(new Error(code), { code, status });
const settled = () => new Promise((r) => setImmediate(r));

/** One page: `next` holds the system's next answers by call (a value, an error to throw, or a function). */
function page() {
  const next: Record<string, unknown[]> = { status: [], resume: [], verify: [], settle: [] };
  const calls: string[] = [];
  const shown: PayState[] = [];
  const timers: { fn: () => void; ms: number; off: boolean }[] = [];
  const windows: Parameters<PaymentWindow['open']>[1][] = [];
  const box = { load: null as Error | null, open: null as Error | null };
  const take = (name: string) => (...given: unknown[]) => {
    calls.push(name);
    const one = next[name].shift();
    if (one instanceof Error) throw one;
    return typeof one === 'function' ? one(...given) : one;
  };
  const booking = {
    status: async (c: Credential) => take('status')(c), resume: async (c: Credential) => take('resume')(c),
    verify: async (c: Credential, s: Signed) => take('verify')(c, s), settle: (c: Credential) => take('settle')(c),
  } as Parameters<typeof createPayment>[0]['booking'];
  const pay = createPayment({
    booking, show: (s) => shown.push(s),
    windowFor: (reading) => ({
      load: async () => { calls.push('load ' + reading); if (box.load) throw box.load; },
      open: (_launch, options) => { calls.push('open'); if (box.open) throw box.open; windows.push(options); },
    }),
    later: (fn, ms) => timers[timers.push({ fn, ms, off: false }) - 1],
    cancel: (t) => { if (t) (t as { off: boolean }).off = true; },
  });
  return {
    pay, next, calls, shown, windows, box,
    last: () => shown.at(-1),
    waiting: () => timers.filter((t) => !t.off).map((t) => t.ms),
    async tick() { const t = timers.find((x) => !x.off); assert.ok(t, 'nothing is waiting'); t.off = true; t.fn(); await settled(); },
  };
}
async function opened() {
  const p = page();
  await p.pay.ready('Birth chart reading');
  p.pay.start(answer(), { phone: '+919812345678', email: 'a@example.com' });
  return p;
}

test('paid: the window’s answer is told to the system, and the reading is booked', async () => {
  const p = await opened();
  assert.deepEqual(p.shown, [{ at: 'open' }]);
  assert.deepEqual(p.windows[0].contact, { phone: '+919812345678', email: 'a@example.com' });
  assert.ok(p.windows[0].left() > 590);
  p.next.verify.push(CONFIRMED);
  p.windows[0].onSuccess(SIGNED);
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 0 }, 'nothing to pay again meanwhile');
  await settled();
  assert.deepEqual(p.last(), { at: 'booked', receipt: CONFIRMED });
  assert.deepEqual(p.calls, ['load Birth chart reading', 'open', 'verify', 'settle']);
  assert.deepEqual(p.waiting(), []);
  p.windows[0].onClose();
  assert.equal(p.last()?.at, 'booked', 'a late close changes nothing');
});

test('paid, but the answer does not get through: it is sent again until it does, never forgotten', async () => {
  const p = await opened();
  p.next.verify.push(refusal('temporarily_unavailable', 503), refusal('', 0), (_c: Credential, s: Signed) => { assert.deepEqual(s, SIGNED); return CONFIRMED; });
  p.windows[0].onSuccess(SIGNED);
  await settled();
  assert.equal(p.last()?.at, 'checking');
  await p.tick();
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 0 });
  await p.tick();
  assert.equal(p.last()?.at, 'booked');
  assert.equal(p.calls.filter((c) => c === 'verify').length, 3);
});

test('an answer of the window that the system refuses is not sent again; it asks where the payment stands', async () => {
  const p = await opened();
  p.next.verify.push(refusal('invalid_request', 422));
  p.next.status.push(receipt({ payment_state: 'pending' }), CONFIRMED);
  p.windows[0].onSuccess(SIGNED);
  await settled();
  await p.tick();
  assert.equal(p.last()?.at, 'checking');
  await p.tick();
  assert.equal(p.last()?.at, 'booked');
});

test('the window closed: "checking", with the minutes left; asked every 5 seconds, then every 30, then no more', async () => {
  const p = await opened();
  p.windows[0].onClose();
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 10 });
  const gaps: number[] = [];
  while (p.waiting().length) { gaps.push(p.waiting()[0]); p.next.status.push(gaps.length % 2 ? receipt() : refusal('', 0)); await p.tick(); }
  assert.deepEqual([gaps.length, gaps.filter((g) => g === 5000).length, gaps.at(-1)], [84, 24, 30_000]);
});

test('the held time ran out unpaid: it says so and still listens; money that comes late still counts', async () => {
  const p = await opened();
  p.windows[0].onClose();
  const over = { appointment_state: 'expired', next_actions: ['check_status', 'contact_support'] };
  p.next.status.push(receipt(over), receipt({ ...over, payment_state: 'failed_observed' }), receipt({ ...over, payment_state: 'pending' }), CONFIRMED);
  await p.tick();
  assert.deepEqual(p.last(), { at: 'late', number: '12345678', long: false });
  await p.tick();
  assert.deepEqual(p.last(), { at: 'late', number: '12345678', long: false }, 'a try that failed is no payment');
  await p.tick();
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 0 });
  await p.tick();
  assert.equal(p.last()?.at, 'booked');
});

test('at the end of the held time it asks every 5 seconds again, once, until the time is let go', async () => {
  const p = await opened();
  p.windows[0].onClose();
  const none = receipt({ hold_expires_at: at(0) });
  const over = receipt({ appointment_state: 'expired', next_actions: ['check_status'], hold_expires_at: at(0) });
  const turn = async (r: Receipt) => { const ms = p.waiting()[0]; p.next.status.push(r); await p.tick(); return ms; };
  for (let i = 0; i < 30; i++) await turn(receipt());
  assert.equal(await turn(none), 30_000);
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 0 });
  for (let i = 0; i < 24; i++) assert.equal(await turn(over), 5_000);
  assert.deepEqual(p.last(), { at: 'late', number: '12345678', long: true }, 'two minutes later it should have been let go');
  assert.equal(await turn(ENDED), 30_000, 'the quick asking begins again only once');
  assert.deepEqual([p.last(), p.waiting()], [{ at: 'ended', paid: false }, []]);
});

test('the held time ran out after the window handed over a payment: it stays "checking"', async () => {
  const p = await opened();
  p.windows[0].onClose();
  p.next.status.push(receipt({ appointment_state: 'expired', next_actions: [] }));
  await p.tick();
  p.next.verify.push(refusal('', 0));
  p.windows[0].onSuccess(SIGNED);
  await settled();
  assert.deepEqual(p.last(), { at: 'checking', number: '12345678', minutes: 0 });
});

test('"Continue to payment": the system says nothing is being paid, and the window opens again', async () => {
  const p = await opened();
  p.windows[0].onClose();
  p.next.resume.push(answer());
  p.pay.again();
  assert.deepEqual(p.last(), { at: 'opening' });
  await settled();
  assert.deepEqual(p.last(), { at: 'open' });
  assert.equal(p.windows.length, 2);
  p.windows[0].onClose();
  assert.deepEqual(p.last(), { at: 'open' }, 'the first window’s close no longer counts');
  assert.deepEqual(p.waiting(), []);
});

test('continuing while a payment is on its way: no second window; asked again a few times, then "checking"', async () => {
  const p = await opened();
  p.windows[0].onClose();
  const busy = answer({ launch: null, retry_after: 3, receipt: receipt({ payment_state: 'pending' }) });
  p.next.resume.push(busy, { ...busy, retry_after: null }, busy, busy, busy);
  p.pay.again();
  await settled();
  assert.deepEqual(p.waiting(), [3000]);
  await p.tick();
  assert.deepEqual(p.waiting(), [5000]);
  await p.tick(); await p.tick(); await p.tick();
  assert.equal(p.windows.length, 1);
  assert.equal(p.last()?.at, 'checking');
});

test('the system was busy with the ready order for a moment: the window still opens by itself, a few tries at most', async () => {
  const p = page(), held = answer({ launch: null, retry_after: 15 });
  await p.pay.ready('Birth chart reading');
  p.next.resume.push(answer());
  p.pay.start(held, {});
  assert.deepEqual([p.last()?.at, p.waiting(), p.windows.length], ['opening', [3000], 0]);
  await p.tick();
  assert.deepEqual([p.last()?.at, p.windows.length], ['open', 1]);
  const q = page();
  await q.pay.ready('Birth chart reading');
  q.next.resume.push(held, held, held, held);
  q.pay.start(held, {});
  await q.tick(); await q.tick(); await q.tick(); await q.tick();
  assert.deepEqual([q.last()?.at, q.windows.length], ['unpaid', 0]);
});

test('continuing fails: Razorpay or the system cannot be reached, or the booking is no longer known', async () => {
  const p = await opened();
  p.windows[0].onClose();
  p.next.resume.push(refusal('', 0));
  p.pay.again();
  await settled();
  assert.equal(p.last()?.at, 'checking');
  p.next.resume.push(refusal('access_unavailable', 403));
  p.pay.again();
  await settled();
  assert.deepEqual(p.last(), { at: 'ended', paid: false });
});

test('the payment window did not open: "not paid yet" while there is time, otherwise the time is given back', async () => {
  const p = page();
  await p.pay.ready('Birth chart reading');
  p.box.open = new Error('payment_unavailable');
  p.pay.start(answer(), {});
  assert.deepEqual(p.last(), { at: 'unpaid', number: '12345678', minutes: 10 });
  const q = page();
  await q.pay.ready('Birth chart reading');
  q.box.open = new Error('hold_ended');
  q.pay.start(answer({ receipt: receipt({ hold_expires_at: at(30) }) }), {});
  assert.deepEqual(q.last(), { at: 'ended', paid: false });
  assert.deepEqual(q.calls.slice(-1), ['settle']);
});

test('Razorpay cannot be reached before the checkout: said at once, nothing is held', async () => {
  const p = page();
  p.box.load = refusal('payment_unavailable', 0);
  await assert.rejects(p.pay.ready('Birth chart reading'), /payment_unavailable/);
  assert.deepEqual(p.shown, []);
});

test('the held time runs out unpaid; a booking cancelled after money came for it', async () => {
  const p = await opened();
  p.windows[0].onClose();
  p.next.status.push(ENDED);
  await p.tick();
  assert.deepEqual(p.last(), { at: 'ended', paid: false });
  const q = await opened();
  q.windows[0].onClose();
  q.next.status.push(receipt({ appointment_state: 'cancelled', captured_paise: 150_000 }));
  await q.tick();
  assert.deepEqual(q.last(), { at: 'ended', paid: true });
  const r = await opened();
  r.windows[0].onClose();
  r.next.status.push(refusal('access_unavailable', 403));
  await r.tick();
  assert.equal(r.last()?.at, 'ended');
});

test('a payment that arrives after the page let go of the booking is still told to the system', async () => {
  const p = await opened();
  p.windows[0].onClose();
  p.next.status.push(ENDED);
  await p.tick();
  p.next.verify.push(refusal('temporarily_unavailable', 503));
  p.windows[0].onSuccess(SIGNED);
  await settled();
  assert.equal(p.calls.at(-1), 'verify');
  assert.equal(p.last()?.at, 'ended');
});

test('an answer that comes after the visitor went on counts for nothing', async () => {
  const p = await opened();
  p.windows[0].onClose();
  let late: (r: Receipt) => void = () => {};
  p.next.status.push(() => new Promise((r) => { late = r; }));
  await p.tick();
  p.next.resume.push(answer());
  p.pay.again();
  await settled();
  late(ENDED);
  await settled();
  assert.deepEqual(p.last(), { at: 'open' });
  let refused: (e: Error) => void = () => {};
  p.windows[1].onClose();
  p.next.resume.push(() => new Promise((_, no) => { refused = no; }), answer());
  p.pay.again();
  await settled();
  p.pay.again();
  await settled();
  refused(refusal('access_unavailable', 403));
  await settled();
  assert.deepEqual(p.last(), { at: 'open' });
});

test('a page opened again: the booking of this browser is taken up where it stands', async () => {
  const held = page();
  held.next.status.push(receipt());
  assert.equal(await held.pay.pick(KEPT), 'taken');
  assert.deepEqual(held.last(), { at: 'checking', number: '12345678', minutes: 10 }, 'a window may still stand open elsewhere');
  held.next.resume.push(answer());
  held.pay.again();
  await settled();
  assert.deepEqual(held.calls, ['status', 'load Birth chart', 'resume', 'open']);

  const booked = page();
  booked.next.status.push(CONFIRMED);
  assert.equal(await booked.pay.pick(KEPT), 'taken');
  assert.equal(booked.last()?.at, 'booked');
});

test('a page opened again with nothing left under it: the browser forgets it and the visitor can book', async () => {
  const past = receipt({ appointment_state: 'confirmed', ends_at: at(-60) });
  for (const found of [ENDED, receipt({ appointment_state: 'cancelled' }), past, refusal('access_unavailable', 403)]) {
    const p = page();
    p.next.status.push(found);
    p.next.settle.push(refusal('receipt_conflict', 0));
    assert.equal(await p.pay.pick(KEPT), 'free');
    assert.deepEqual([p.calls, p.shown], [['status', 'settle'], []]);
  }
  const p = page();
  p.next.status.push(refusal('', 0));
  assert.equal(await p.pay.pick(KEPT), 'unknown');
  assert.deepEqual(p.calls, ['status'], 'an unknown outcome is kept');
});

test('nothing to continue: the button does nothing', () => {
  const p = page();
  p.pay.again();
  assert.deepEqual(p.calls, []);
});

test('the browser’s own clock is used when none is given', async () => {
  const shown: PayState[] = [];
  let close = () => {};
  const pay = createPayment({
    booking: { status: async () => receipt(), resume: async () => answer(), verify: async () => CONFIRMED, settle: () => {} },
    show: (s) => shown.push(s), windowFor: () => ({ load: async () => {}, open: (_l, o) => { close = o.onClose; } }),
  });
  await pay.ready('Birth chart reading');
  pay.start(answer(), {});
  close();
  pay.start(answer(), {});
  assert.deepEqual(shown.map((s) => s.at), ['open', 'checking', 'open']);
});

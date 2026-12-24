# "My booking": the one-time code and the private link (settings format 3)

Chunk 04 B3 (migration 079; `engine/appointment_system/booking_lookup.py`, `booking_link.py`; browser
`browser/booking/format-3-lookup.mjs`). A visitor opens her bookings in one of three ways:

| Way | When | Steps (rule 10.11) |
| --- | --- | --- |
| The private link in a confirmation, move or reminder | always, once the website's pack has `links.myBooking` | 1 tap |
| The one-time code | `lookup: "code"` (and on any website whose page offers it) | number (1 field) → code (1 field) → her bookings: 2 screens, 2 buttons |
| The full name and mobile number | `lookup` absent or `"name_phone"` (today's pages) | 2 fields, 1 button |

## The setting

`lookup` is an optional top-level member of the settings: `"name_phone"` (absent means this) or `"code"`. With `"code"`,
`POST /api/booking/details` answers `409 {"code":"lookup_by_code"}` in both layers (Python `booking_lookup.py`, SQL
`booking_details`, re-made in 079), so nobody who knows a name and a number can list a person's visits. The room changes
it through `website.save` with the feature `website.change`. The public read (and so the booking policy's `read`)
carries it as `site.lookup` while the settings do (077), so a page shows the form the room chose; absent there means the
name-and-phone lookup.

## The one-time code

| Route | Body | Success | Refusals |
| --- | --- | --- | --- |
| `POST /api/booking/lookup/start` | `{"operation_id","phone","language","turnstile_token"}` | `200 {"code":"code_sent","challenge","channel":"sms"\|"email","expires_at","resend_at","sends_left","tries_left"}` | `context_expired` 403, `request_conflict` 409, `invalid_request` 422, `turnstile_required` 409, `turnstile_unavailable` 503, `code_wait` 429, `code_sends_used` 429, `code_limit_reached` 429, `lookup_unavailable` 503 |
| `POST /api/booking/lookup/resend` | `{"operation_id","challenge"}` | as start | as start, and `code_expired` 410, `code_tries_used` 429 |
| `POST /api/booking/lookup/check` | `{"operation_id","challenge","code"}` | `200 {"code":"verified","grant","expires_at"}` | `code_wrong` 422 (`tries_left`), `code_expired` 410, `code_tries_used` 429, `context_expired`, `request_conflict` |
| `POST /api/booking/lookup/list` | `{"grant","request_id"?,"cursor"?}` | as `/api/booking/details`: `kind:"list"` or `kind:"detail"` with `receipt` | `lookup_expired` 410, `invalid_cursor` 422, `booking_not_found` 404 |

- **Admission** (every lookup and link request, `booking_lookup.guard`): the website's own `Origin`, an activation
  epoch, and the per-address limits of the name-and-phone lookup (`consume_booking_lookup_limits`: 10 a minute, 60 a
  quarter of an hour per client address). A refusal answers as the details route: `access_unavailable` 403,
  `please_wait` 429 with `Retry-After`, `temporarily_unavailable` 503.
- **Context:** the existing booking context cookie `__Host-appointment-checkout` (`POST /api/checkout-context`); no new
  cookie. A missing or ended context answers `context_expired`.
- **Rows:** the phone code's own tables (054) with the purpose `booking_lookup` (076): challenges, grants and actions.
  The same keys (`BOOKING_PHONE_CODE_DIGEST_KEYS` for the code's and the grant's keyed digests,
  `BOOKING_MESSAGE_VALUES_KEYS` for the code sealed for sending); the database never sees a code or a grant in clear.
  A lookup and a booking code in one context never end each other (079 keeps the booking code's start, resend and
  check to the purpose `direct_booking`), and checkout takes only `direct_booking` grants.
- **Limits:** the phone code's rules, counted apart from the booking code's (`booking_lookup_refusal`; each action row
  carries its `purpose`): 30 seconds between sends, three sends and five tries per challenge, ten minutes per code; per
  number five lookup codes an hour and ten a day; wrong tries counted per context and number; a daily budget for the
  website of its own, the same number as `messages.code_daily_limit` counted over lookups only. So lookups never use up
  a booking's code (its per-number counts, wrong tries and daily limit count `direct_booking` rows only, 079's
  `phone_code_refusal`), nor the reverse. Turnstile (action `booking_lookup`) at start; a retry of an answered
  operation gets that answer again.
- **Channel**, from configuration alone (`booking_lookup_channel`), before the number is looked at:
  1. `sms` when SMS can send the `lookupCode` message in every language of the settings (`sms_code_ready`, 076: the SMS
     connection ready and the kind's SMS words registered);
  2. else `email` when the mail connection exists and the pack has the kind's email words for the visitor's language:
     the code goes to the address on that number's most recent confirmed booking that has one (`booking_lookup_email`:
     a cancelled one counts, as every cancellation starts from confirmed; never a hold, a lapsed hold or one awaiting
     review, which anyone can leave with any number), through the verification lane and the Resend sender. The
     address is pinned on the challenge at the start and at each resend (`phone_code_challenges.destination_digest`,
     `booking_lookup_pin`: sha-256 of the address without case or surrounding spaces), and the claim
     (`entry_claim_message_job`) sends only while the number's address is still that one;
  3. else `lookup_unavailable` (the page says: "We cannot send a code right now. Use the link in your confirmation, or
     call us."). Nothing is stored.
  Never both. A resend while its channel can no longer send is `lookup_unavailable`.
- **Never telling who has bookings:** the start answer is the same whether or not the number has bookings, and names
  the channel only (no masked address: that alone would say the number has bookings; RD-92). Every start and resend
  counts as a send for the limits either way, so a limit is reached at the same count; every `code_sent` wakes the
  lanes. Every start and resend queues its message, so the request does the same work either way; the claim sends
  nothing for a number with no bookings (no paid SMS for a number with nothing to show) or, by email, with no address
  (`not_sent`, `no_destination`); a check of a challenge whose code was never sent answers `code_wrong` like any wrong
  code.
- **The grant** (`booking_lookup`) is bound to the context and the number, lives 30 minutes (never past its context)
  and is not used up by `list`. What it reaches depends on what was proven: a code by SMS proves the number, so `list`
  answers all the number's bookings; a code by email proves an address, not the number, so `list` answers only the
  bookings that carry both the number and the address pinned on the challenge. Someone who books with another
  person's number (or mistypes his own) and his own address therefore sees only his own bookings, never hers. Upcoming
  first (not cancelled, not ended, not a lapsed hold), earliest first; then the earlier and the cancelled ones, latest
  first; 20 a page with the details route's cursor. With `request_id`: that booking's receipt facts, if the grant
  reaches it.
- **Never in any answer:** the note, the preparation (birth details, the question, the second person), the age, the
  booker's name, the phone, the email. The summaries and the receipt facts are the details route's own (allow-lists).

## How a booking says what kind of talk it is (rc.3)

A booking's detail carries `meeting_mode` (`chat` among them) and, for a chat or a call that has one, `contact_channel`
(`whatsapp` or `phone`). The page writes the way in the words of `messages.mjs` (`wayName`): "WhatsApp chat", "WhatsApp
call", "Phone call"; "व्हाट्सऐप चैट", "व्हाट्सऐप कॉल", "फ़ोन कॉल"; in Hinglish as in English. The number it was booked with is in no answer, so
the page shows none. A booking without a `contact_channel` reads as before.

## The private link

- **Token:** `l1.<key id>.<booking id: 16 bytes, base64url, 22 characters>.<MAC>`, the MAC
  `KeyRing.digest(record='booking-link:'+<booking uuid>, value=<link_epoch as ASCII decimal>, key_id=<key id>)` (64 hex,
  HMAC-SHA-256 bound to the installation, the environment and the purpose `booking-link`). One spelling per booking.
- **Host value:** `BOOKING_BOOKING_LINK_KEYS`, a key ring like the others:
  `{"version": 1, "installation_id": "…", "environment": "production", "purpose": "booking-link", "active": "k1", "keys": {"k1": "<32 random bytes, URL-safe base64>"}}`.
  Rotation: add the new key and make it active, keep the old one while old links should still open (a year, the
  messages' life), then remove it; a removed key ends its links. It shares no key with the booking's own rings
  (receipt, context, risk) or the phone code's (`booking_link.separate`, `keys.independent`): the host loads it only
  beside them (`keys_from_environment`; otherwise the link is off).
- **The page** is the website's own "My booking" page; the pack's `links.myBooking` is
  `{<language>: "https://<site><page path>#k={linkKey}"}` and the messages carry `{link}` (the whole address) or
  `{linkKey}` (the token, for a URL button). `booking_link.message_values(keys, booking, link_epoch, template)` makes
  both. The page reads the token from the fragment once, on opening, with `takeLinkToken()`, which takes the fragment
  off the address bar (`history.replaceState`, no new history entry) so the token stays out of history, bookmarks and
  copied addresses (a fragment never reaches a server or its logs), and posts it: `POST /api/booking/link {"token"}` →
  the details route's `kind:"detail"` answer. The "My booking" page carries no third-party script (analytics, chat,
  advertising), which could read the address before it is cleared.
- **Ends:** a contact correction to a new number or email raises the booking's `link_epoch` (078's
  `entry_studio_support_change`), which ends every earlier link; the booking's erasure (366 days,
  `consultation-record-v1`) ends it. Every bad, foreign (another installation's), rotated-out, raised-epoch, erased or
  unknown token answers the same `404 {"code":"link_unavailable"}`; the MAC is compared in constant time and checked
  before anything the database answered is used (`api_booking_link(p_booking, p_epoch)` answers
  `{"code":"ok","link_epoch","server_now","booking"}` or `{"code":"link_unavailable"}`).
- Nothing secret is stored; the token never appears in a query string or a log.

## Cancelling a booking (rc.3; migration 088)

**What it does.** A website may let its customers cancel by themselves, in "My booking", without calling:

```json
"lookup": "code",
"self_cancel": true
```

`self_cancel` left out or `false`: nobody cancels online and every answer is as before. It needs `lookup: "code"`, because
a name and a number are never proof enough to cancel. What the customer gets back is the astrologer's own rule
([format-3-booking.md](format-3-booking.md), "Cancelling: `refund_then_move`"), shown before she presses.

**What the customer meets.** In her open booking one button, "Cancel booking"; then one question with the money in one
line ("You will get ₹600 back."), "Yes, cancel" and "Keep my booking". Two presses, no field.

**The messages must say it too.** The starting words tell customers to contact the person to cancel: see
[format-3-messages.md](format-3-messages.md), "When customers cancel by themselves".

**The member `cancel`.** The two answers that show one booking (`POST /api/booking/link`; `POST
/api/booking/lookup/list` with `request_id`) carry it beside `receipt` while that booking can be cancelled: `self_cancel`
is on, the booking is confirmed and has not started. Otherwise it is left out. The name-and-number answer never has it.

```json
"cancel": {"refund": "full", "amount_paise": 60000, "full_until": "2027-01-04T09:00:00+00:00", "free_move": true}
```

| `refund` | When | `amount_paise` |
| --- | --- | --- |
| `full` | the rule gives the fee back now; or all of it was returned already, under every rule and at every hour | what is still owed: paid less already returned (0 when all of it was returned already) |
| `none` | the rule gives nothing back now | 0 |
| `talk` | the astrologer decides with the customer (`talk`, and a paid booking of a 1.x website, which froze no rule) | 0 |
| `nothing_paid` | booked to be paid at the consultation, or nothing was accepted | 0 |

`full_until` is the moment `full` ends, or `null` where there is none; `free_move` says that one free move to another
time is still left: under `refund_then_move`, and under `one_change` until the customer's own change was made.

**`POST /api/booking/cancel`** (`booking_cancel.py`; private, never cached; the website's own `Origin`, the booking context
cookie and the lookup's per-address limits, counted together with it). The body is exactly:

```json
{"operation_id": "<new UUID>", "revision": 1, "refund": "full", "amount_paise": 60000, "token": "l1.…"}
```

`revision` is the receipt's `booking_revision`; `refund` and `amount_paise` are what the page showed. The proof is either
`token` (the private link's) or `grant` with `request_id` (the one-time code's), never both.

| Answer | Status | When |
| --- | --- | --- |
| `{"code":"cancelled","revision","refund","amount_paise","email"}` | 200 | cancelled. `email`: a confirmation goes to the customer |
| `{"code":"cancel_changed","cancel":{…},"booking_revision"}` | 409 | what the page showed is no longer true (moved meanwhile, the free hours are over, a part was returned): nothing is cancelled. Read the booking again (its time may be another one now), show it and ask again |
| `cancel_closed` | 409 | already cancelled, started, not confirmed, or `self_cancel` is off |
| `link_unavailable` | 404 | a wrong, foreign, ended or erased link |
| `booking_not_found` | 404 | the code's grant does not reach this booking |
| `lookup_expired` | 410 | the code's 30 minutes are over |
| `request_conflict` | 409 | the operation id was used for something else |
| `invalid_request` | 422 | the body |
| `please_wait` | 429 | the limits, with `Retry-After` |
| `context_expired`, `access_unavailable` | 403 | no page context; another website's page |
| `temporarily_unavailable` | 503 | the database did not answer |

- **The same operation again** (a lost answer) needs the proof again and gets the same answer; nothing is cancelled twice.
- **Judged under the booking's lock, at one instant:** the proof, the rule, the revision, the word and the amount. So when
  the customer and the team press together, or the free hours end between reading and pressing, one thing happens, one
  set of messages goes out and one refund item opens.
- **One cancel for everybody** (`cancel_confirmed_booking`): the staff's cancel and the customer's do the same work: the
  time is free at once, the messages, the calendar and the records go out, and a paid booking opens a refund item. The
  refund itself is made by a person (RD-59), so no answer and no word of the page says that money was returned.
- **Never in any answer:** who else changed or cancelled the booking (RD-49).

**The member `cancelled`.** Opened again after the cancel, by the same two answers, the booking says what comes back of
its money, in the words of the cancel's own answer, whoever cancelled it:

```json
"cancelled": {"refund": "full", "amount_paise": 60000}
```

| `refund` | When | `amount_paise` |
| --- | --- | --- |
| `full` | the cancellation owes the money (`refund_paise`, stored when it was made) | what is still to come back; 0 once Razorpay has said that everything was returned, also where nothing was owed. A refund that failed is still to come |
| `none` | it owes nothing, or the team closed an open question as "no refund" | 0 |
| `talk` | a person decides; the promised refund was closed as "no refund"; or everything was already on its way back before the cancel and then failed to arrive | 0 |
| `nothing_paid` | booked to be paid at the consultation, or nothing was accepted | 0 |

It is left out while the booking stands; where `self_cancel` is off, so every website without it answers as before; for
a booking cancelled before 088, which stored nothing; and where some money was returned although none was owed for
certain, or the team alone says a refund was made: the receipt's `refunded_paise` says what Razorpay has said. The
name-and-number answer never has it. `booking_cancelled_money` (088) decides it.

**While booking is switched off** a customer must still be able to cancel. With `self_cancel` on, the paths
`/api/booking/link`, `/api/booking/lookup/*`, `/api/booking/cancel` and `/api/checkout-context` stay open
(`visibility.py`, which reads `my_booking_open()` at most every five seconds); everything else answers as it does while
booking is off. A page context made in that time can never book: it belongs to no activation, and every booking path
refuses it for ever; once booking is on, the page gets a new one by itself. Without `self_cancel`, or when it cannot be
read, these paths answer today's `404 {"code":"page_unavailable"}`. A website of ready-built pages closes them in its own
routing before the server is asked; its customers call until booking is on again.

**On the page** (`browser/booking/format-3-cancel.mjs`):

```js
let {booking, cancel} = await links.open(token);   // or codes.detail(request_id)
if (cancel) show(refundWords(cancel, 'en'));        // no `cancel`: no button
const cancelling = createCancel();                  // once for this open booking: the same one for every press

async function press() {                            // "Yes, cancel"
  try {
    const done = await cancelling.cancel({token}, {booking_revision: booking.booking_revision, cancel});
    if (done.code === 'cancelled') return show(cancelledWords(done, 'en'));
    ({booking, cancel} = await links.open(token));  // 'cancel_changed': nothing was cancelled
    return showAgain(cancelWords('en').changed);    // the booking as it is now, and the question again
  } catch (error) {
    if (error.code === 'temporarily_unavailable') return show(cancelWords('en').again);
    if (error.code !== 'cancel_closed') return show(messageFor(error, 'en'));   // messages.mjs
    ({booking, cancel} = await links.open(token));
    show(booking.appointment_state === 'cancelled' ? cancelWords('en').done : cancelWords('en').closed);
  }
}
```

A booking that is cancelled when it is opened shows its money in one line, beside the receipt:

```js
const {booking, cancelled} = await links.open(token);
if (cancelled) show(cancelledMoneyWords(cancelled, 'en'));   // "You will get ₹600 back."; '' where nothing was paid
```

With a one-time code the proof is `codes.proof(request_id)`. `cancelWords(language)` has the words of the buttons and the
outcomes, in English, Hindi and Hinglish.

- **Keep the same `createCancel()` for as long as the booking is open.** It keeps one operation id until the outcome is
  known, so pressing again after a lost answer is always safe. A new one for every press asks for a new cancellation: a
  customer whose booking was cancelled the first time would read that it can no longer be cancelled.
- **After `cancel_closed`, open the booking again first.** If it now says cancelled, show that, and only otherwise the
  words of `closed`. Another tab, or the team cancelling at the same moment, gives the same answer.

## Removal

The lookup's challenges, grants, actions and code rows are message traces, removed one UTC day at a time 366 days old
(`message-traces-v1`, [format-3-records.md](format-3-records.md)). The booker's name, the relation and the age are
blanked with the booking 366 days after the consultation (`consultation-record-v1`); `guardian_at` stays as the
agreement's proof.

## Wiring

- `application.py`: `create_application(..., booking_link_keys=None)` calls
  `booking_lookup.add_my_booking_routes(app, store, settings, verified_client_address, phone_code_keys=phone_code_keys,
  link_keys=booking_link_keys, turnstile=turnstile, wake=wake_publisher, message_mode=message_mode)`; the request
  boundary sends these paths `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow` as it does the
  details route; the message lanes take the same ring (`MessageLanes(…, link_keys=booking_link_keys)`), and so does the
  booking email lane (`recovery_contract.operation`: `run_email_delivery_once(…, link_keys=…)`), so a visitor's
  WhatsApp and email can carry `{link}` ([format-3-messages.md](format-3-messages.md), "Who booked, for whom, and the
  private link").
- `hosting.py`: `booking_link_keys=optional(booking_link.keys_from_environment, environment, settings, phone_code_keys)`,
  passed on; the configuration evidence's `phone_code` object says `link_keys` (whether the ring is set, never a key).
- `turnstile.py`: the action `booking_lookup` (the start's Turnstile check).

## Known limits

- **The answers carry the receipt facts** (security read 04, L4, accepted, RD-141): the link's and the code lookup's
  detail is the details route's receipt, so a forwarded link also hands over the booking's Meet link and, for an online
  booking, the Razorpay payment reference and order id. The full name and the mobile number answer the same receipt
  facts: they are a knowledge match, not proof, which is the owner's expressly chosen rule
  ([booking-details.md](booking-details.md)). Session 07's outside read (M-1) recommends leaving `meet_url`,
  `payment_reference` and `provider_order_id` out of that answer; it would change what a visitor sees, so it is
  left to the owner.
- **Whoever holds the private link can cancel the booking** while `self_cancel` is on, as whoever holds it can read it:
  the link is the proof. It ends with a corrected contact. No money moves by itself, and the message about the cancel
  goes to the customer's own address and number.
- **The default is the name-and-phone lookup** (`lookup` absent; N1): a new website that wants only the code sets
  `lookup: "code"`.
- `api_booking_link` reads the booking's facts for the web login before Python checks the MAC (N3, accepted in
  session 07): the facts answer only to the web login (the database credential is the gate; the booking id itself is
  not a secret, it travels in every link), Python's constant-time MAC check runs before any fact is used or answered,
  and the MAC key lives only in Python by design. A database-side check would need a record of the links issued (a
  later release's option).

"""The joined whole of 2.0.0-rc.3 (`joined_site.Joined`): one customer's journey for each way to talk, from the public
read to the time being free again, then the edges where several of the release's parts decide together, and what a person
with bad intent could try across them. Everything goes through the package's own addresses: the public routes, the plug,
the lanes. All invented."""
from datetime import datetime, timedelta, timezone
import json
import re
import time
from uuid import uuid4

from tools.checks.sql_target import literal
from .joined_site import (ABROAD, ALL_DAY, CUSTOMER_PHONE, FEE, LONG_CHAT, LONG_FEE, MEET, NIGHT, OTHER_FEE, RULE, WAYS, ZONE, Customer,
                          Joined, document)
from .test_plug_end_to_end import Person, Session

FULL = {'refund': 'full', 'amount_paise': FEE}
# The words a way takes in the customer's email, and in the calendar file's place.
HOW = {'chat|en': ('How: WhatsApp chat. Asha ji will message you.', 'WhatsApp chat'),
       'phone|hi': ('कैसे: फ़ोन कॉल। आशा जी आपको कॉल करेंगे।', 'फ़ोन कॉल'),
       'google_meet|hi-Latn': ('Kaise: Google Meet par video call', None),
       'whatsapp|en': ('How: WhatsApp call. Asha ji will call you.', 'WhatsApp call'),
       'chat|hi': ('कैसे: व्हाट्सऐप चैट। आशा जी आपको मैसेज करेंगे।', 'व्हाट्सऐप चैट'),
       'whatsapp|hi-Latn': ('WhatsApp call', 'WhatsApp call')}
HERS = {'chat': 'कैसे: व्हाट्सऐप चैट', 'phone': 'कैसे: फ़ोन कॉल', 'whatsapp': 'कैसे: व्हाट्सऐप कॉल', 'google_meet': 'कैसे: Google Meet वीडियो कॉल'}
FULL_REFUND = {'en': 'You will get a full refund.', 'hi': 'आपको पूरा रिफ़ंड मिलेगा।', 'hi-Latn': 'Aapko poora refund milega.'}
MY_BOOKING = {'en': '/my-booking#k=', 'hi': '/hi/my-booking#k=', 'hi-Latn': '/hinglish/my-booking#k='}
NEVER = re.compile(r'paid in advance|online only|refunded|the office|\{[A-Za-z]|undefined|null', re.I)


def said(letter):
    """Everything a letter says: its subject, its plain text and the words of its page."""
    page = re.sub('(?s)<(style|script|title|head)[^>]*>.*?</\\1>', ' ', letter['html'])
    return ' '.join((letter['subject'], letter['text'], re.sub('<[^>]*>', ' ', page)))


def digits(text):
    return re.sub('[^0-9]', '', text)


class Journeys(Joined):
    """Read, free times, checkout, order, payment, confirmation, emails, "My booking", cancel, refund, free again."""

    def walk(self, days, way, language, *, phone=CUSTOMER_PHONE, asked=None, channel=None, service='asha-first', fee=FEE, by='link'):
        customer = Customer(self, phone=phone, language=language)
        read = customer.page()
        asha = next(item for item in read['providers'] if item['id'] == 'asha')
        entry = next(item for item in asha['services'] if item['id'] == service)
        self.assertEqual([item for item in entry['meetings']], [{'kind': kind, 'bookable': True} for kind in WAYS])
        self.assertEqual((asha['payment'], asha['cancellation']), ('online', RULE))
        self.assertEqual(entry.get('fees', {}).get(way, entry['pricing']['amount_paise']), fee)
        starts = self.local(days)
        times = customer.free(service, datetime.fromisoformat(starts).date())
        self.assertIn(datetime.fromisoformat(starts), self.starts(times))
        self.assertEqual(times['promise'], entry['promise'])

        # The checkout and the order: this way's fee, this way's channel, the time taken.
        booking = customer.reserve(service, way, starts, promise=entry['promise'], contact_channel=asked)
        receipt = booking.answer['receipt']
        self.assertEqual((receipt['appointment_state'], receipt['amount_paise'], receipt['meeting_mode'], receipt.get('contact_channel')),
                         ('held', fee, way, channel))
        self.assertEqual((booking.answer['checkout']['amount_paise'], self.pretend.orders[booking.order][1]['amount']), (fee, fee))
        self.assertFalse(self.offered(starts, service))
        self.assertNotIn('cancel', booking.opened().json(), 'a held booking is not cancelled from "My booking"')
        self.assertEqual(self.posted(), [], 'nothing is written before the money is there')

        # The payment and the confirmation.
        answer = booking.pay()
        self.assertEqual(answer.status_code, 200, answer.text)
        paid = answer.json()['receipt']
        self.assertEqual((paid['appointment_state'], paid['payment_state'], paid['captured_paise'], paid['contact_channel'] if channel else None),
                         ('confirmed', 'captured', fee, channel))
        self.assertEqual(self.meetings_made(), 1, 'the video call, the chat or the call in her calendar (093)')

        # The emails: the customer's in her language, the adviser's in hers, one of each.
        letters = self.posted()
        self.assertEqual(sorted(letter['to'][0] for letter in letters), ['asha@example.test', customer.email])
        mine, hers = self.letter(letters, customer.email), self.letter(letters, 'asha@example.test')
        named = channel if way == 'phone' and channel == 'whatsapp' else way
        words, place = HOW[named + '|' + language]
        rupees = format(fee // 100, ',')
        for text in (words, '₹' + rupees, MY_BOOKING[language]):
            self.assertIn(text, mine['text'])
        self.assertIn(HERS[named], hers['text'])
        self.assertNotIn('#k=', hers['text'], "the customer's private link is the customer's alone")
        self.assertEqual(MEET in mine['text'], way == 'google_meet')
        for letter in letters:
            self.assertIsNone(NEVER.search(said(letter)), letter['text'])
        lines = self.calendar_file(mine)
        self.assertEqual([line for line in lines if line.startswith('LOCATION')], ['LOCATION:' + place] if place else [])
        self.assertNotIn(digits(phone)[-10:], digits(''.join(lines)))
        self.assertIn('DTSTART:' + datetime.fromisoformat(starts).astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ'), lines)

        # "My booking", by the link of the email itself or by a one-time code.
        if by == 'link':
            proof = {'token': self.link_in(mine)}
            read = booking.opened(proof['token'])
        else:
            grant, letter = self.grant(customer)
            self.assertIsNone(NEVER.search(said(letter)))
            proof = {'grant': grant, 'request_id': booking.request}
            read = customer.post('/api/booking/lookup/list', {'grant': grant, 'request_id': booking.request})
        self.assertEqual(read.status_code, 200, read.text)
        seen = read.json()
        offer = seen['cancel']
        self.assertEqual((seen['receipt']['appointment_state'], seen['receipt'].get('contact_channel'), offer['refund'], offer['amount_paise'],
                          offer['free_move']), ('confirmed', channel, 'full', fee, True))
        self.same(offer['full_until'], (datetime.fromisoformat(starts) - timedelta(hours=24)).isoformat())
        self.assertEqual(seen['receipt']['meet_url'], MEET if way == 'google_meet' else None)
        self.no_numbers(seen['receipt'], phone)
        # The day-before reminder waits.
        self.assertEqual(self.reminder(booking), ['pending'])

        # The customer cancels.
        done = booking.cancel(offer, proof=proof, revision=seen['receipt']['booking_revision'])
        self.assertEqual((done.status_code, done.json()), (200, {'code': 'cancelled', 'revision': 2, 'refund': 'full', 'amount_paise': fee, 'email': True}))
        self.meetings_made()
        after = self.posted()
        self.assertEqual(sorted(letter['to'][0] for letter in after), ['asha@example.test', customer.email])
        told = self.letter(after, customer.email)
        self.assertIn(FULL_REFUND[language], told['text'])
        self.assertIn('STATUS:CANCELLED', self.calendar_file(told))
        for letter in after:
            self.assertIsNone(NEVER.search(said(letter)), letter['text'])
            self.assertNotRegex(letter['text'], '(?i)asked by|cancelled by|support')
        self.assertNotIn(FULL_REFUND[language], self.letter(after, 'asha@example.test')['text'])
        self.assertEqual(self.reminder(booking), ['suppressed'])
        # The master is told what to give back; nothing else is open.
        item, = self.to_do(booking)
        self.assertEqual((item['cause'], item['verdict'], item['refund_paise'], item['amount_paise'], item['refund_seen_paise']),
                         ('cancelled', 'refund', fee, fee, 0))
        again = booking.opened().json()
        self.assertEqual((again['receipt']['appointment_state'], again['receipt']['payment_state'], 'cancel' in again), ('cancelled', 'captured', False))

        # The time is free at once, and somebody else's.
        self.assertTrue(self.offered(starts, service))
        other = Customer(self, phone='+919876543298', email='second@example.com')
        theirs = other.book(service, 'chat', starts)
        self.assertFalse(self.offered(starts, service))
        self.assertEqual((theirs.row()['state'], booking.row()['state']), ('confirmed', 'cancelled'))
        # The first customer's link still opens her own booking and nothing of the second's.
        mine = booking.opened().json()['receipt']
        self.assertEqual((mine['request_id'], mine['appointment_state']), (booking.request, 'cancelled'))
        return booking, theirs

    def no_numbers(self, receipt, phone):
        """The customer's number is in no fact of the receipt."""
        for name, value in receipt.items():
            if name not in ('seller', 'booking_number', 'request_id', 'payment_reference'):
                self.assertNotIn(digits(phone)[-10:], digits(json.dumps(value)) if type(value) is not str else value, name)

    def reminder(self, booking):
        return self.db.value("SELECT coalesce(jsonb_agg(state ORDER BY booking_revision),'[]'::jsonb) FROM appointment_system.delivery_jobs "
                             "WHERE kind='booking_reminder' AND booking_id=" + literal(booking.id) + ';')

    def test_a_chat_in_english_by_the_private_link(self):
        self.walk(3, 'chat', 'en', channel='whatsapp')

    def test_a_chat_that_costs_its_own_fee_in_hindi_by_a_code(self):
        self.walk(4, 'chat', 'hi', channel='whatsapp', service='asha-long', fee=LONG_CHAT, by='code')

    def test_an_ordinary_call_in_hindi_by_a_code(self):
        self.walk(5, 'phone', 'hi', channel='phone', by='code')

    def test_a_call_from_abroad_goes_to_whatsapp(self):
        self.walk(6, 'phone', 'en', phone=ABROAD, channel='whatsapp', by='code')

    def test_a_call_asked_on_whatsapp_in_hinglish(self):
        self.walk(7, 'phone', 'hi-Latn', asked='whatsapp', channel='whatsapp', service='asha-long', fee=LONG_FEE)

    def test_a_google_meet_in_hinglish_by_the_private_link(self):
        self.walk(8, 'google_meet', 'hi-Latn')

    def test_the_adviser_beside_her_keeps_the_older_rule_and_her_own_fee(self):
        """Meera's bookings on the same website: no refund rule of Asha's, no way chosen, her own account and fee."""
        customer = Customer(self)
        meera = next(item for item in customer.page()['providers'] if item['id'] == 'meera')
        self.assertEqual((meera['cancellation'], 'meetings' in meera['services'][0], 'fees' in meera['services'][0]), ({'rule': 'talk', 'hours': None}, False, False))
        booking = customer.book('meera-first', None, self.local(4))
        self.assertEqual((booking.row()['amount_paise'], booking.answer['receipt']['meeting_mode'], self.pretend.orders[booking.order][0][0]),
                         (OTHER_FEE, 'google_meet', 'SyntheticMeera'))
        self.meetings_made()
        self.posted()
        detail = self.room('bookings.detail', {'claim_id': booking.claim()})
        self.assertNotIn('contact_channel', detail)
        offer = booking.opened().json()['cancel']
        self.assertEqual((offer['refund'], offer['amount_paise'], offer['free_move']), ('talk', 0, False))
        self.assertEqual(booking.cancel(offer).json()['refund'], 'talk')
        letters = self.posted()
        self.assertEqual({letter['to'][0] for letter in letters}, {'meera@example.test', customer.email})
        self.assertNotIn('refund', self.letter(letters, customer.email)['text'])
        item, = self.to_do(booking)
        self.assertNotIn('verdict', item)
        self.assertEqual((item['amount_paise'], item['refund_seen_paise']), (OTHER_FEE, 0))


def around(moment, *, hours=1):
    """A band of 24 hours' notice around a local time, an hour each side."""
    return NIGHT | {'start': (moment - timedelta(hours=hours)).strftime('%H:%M'), 'end': (moment + timedelta(hours=hours)).strftime('%H:%M')}


class Edges(Joined):
    def day(self, days, *, provider='asha'):
        return self.now().date() + timedelta(days=days)

    def moves(self, booking, session=None):
        """The free times the room is offered for a move, as instants."""
        answer = self.room('bookings.free_times', {'claim_id': booking.claim()}, session=session)
        return {datetime.fromisoformat(value) for value in re.findall(r'"(\d{4}-\d\d-\d\dT[^"]+)"', json.dumps(answer))}

    def move(self, booking, starts, *, session=None, asked_by=None):
        body = {'claim_id': booking.claim(), 'expected_revision': booking.row()['revision'], 'starts_at': starts}
        return self.change('bookings.move', body | ({'asked_by': asked_by} if asked_by else {}), session=session or self.master)

    def test_a_start_exactly_24_hours_ahead_in_the_band_is_judged_alike_by_all(self):
        """The read, the checkout's two looks and a staff move allow the same last minute and refuse the next one."""
        before = Customer(self, phone='+919876543290', email='second@example.com').book('meera-first', None, self.local(5))
        if self.now().second > 15:  # a whole minute's room for the walk below
            time.sleep(61 - self.now().second)
        limit = self.now().replace(second=0, microsecond=0) + timedelta(minutes=1)
        starts = (limit + timedelta(days=1)).isoformat()
        self.use(document(notice_bands=[around(limit)]))
        for name in ('asha', 'meera'):  # a start on that very minute, for both advisers, whose bands are the website's
            self.hours(name, [entry | {'extra_starts': [limit.strftime('%H:%M')]} for entry in ALL_DAY])
        customer = Customer(self)
        customer.page()
        for service in ('asha-first', 'meera-first'):
            self.assertTrue(self.offered(starts, service), (service, starts, self.now()))
        self.assertIn(datetime.fromisoformat(starts), self.moves(before))
        answer = self.move(before, starts)
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(self.move(before, self.local(5)).status_code, 200)
        held = customer.reserve('asha-first', 'phone', starts)
        self.assertLess(self.now(), limit, 'the walk took longer than its minute')
        time.sleep(max(0, (limit - self.now()).total_seconds()) + .2)
        self.assertFalse(self.offered(starts, 'meera-first'))
        self.assertNotIn(datetime.fromisoformat(starts), self.moves(before))
        refused = customer.checkout(customer.body('meera-first', None, starts))
        self.assertEqual((refused.status_code, refused.json()['code']), (409, 'time_unavailable'), refused.text)
        refused = self.move(before, starts)
        self.assertEqual((refused.status_code, refused.json()), (409, {'code': 'time_unavailable'}))
        # The one who reserved in that last minute keeps the time: it is paid and confirmed as agreed.
        self.assertEqual(held.pay().json()['receipt']['appointment_state'], 'confirmed')

    def test_an_hour_from_23_30_runs_into_the_next_day_everywhere(self):
        starts, night, after = self.local(4, '23:30'), self.day(4), self.day(5)
        customer = Customer(self, language='en')
        customer.page()
        booking = customer.book('asha-first', 'phone', starts)
        ends = datetime.fromisoformat(starts) + timedelta(hours=1)
        self.same(booking.row()['ends_at'], ends.isoformat())
        free = {moment.strftime('%d %H:%M') for day in (night, after) for moment in
                (value.astimezone(ZONE) for value in self.starts(customer.free('asha-first', day)))}
        here, there = night.strftime('%d '), after.strftime('%d ')
        self.assertIn(here + '22:30', free)
        for taken in (here + '23:00', here + '23:30', there + '00:00'):
            self.assertNotIn(taken, free)
        self.assertIn(there + '00:30', free)
        # Both of the room's days show it, once each, with the same way and channel.
        for day in (night, after):
            answer = self.room('bookings.range', {'day': str(day)})
            shown = [item for item in answer['items'] if item['id'] == booking.claim()]
            self.assertEqual([(item['kind'], item['contact_channel']) for item in shown], [('appointment', 'phone')], day)
            self.same(shown[0]['starts_at'], starts)
        letters = self.posted()
        lines = self.calendar_file(self.letter(letters, customer.email))
        self.assertIn('DTEND:' + ends.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ'), lines)
        self.assertIn(night.strftime('%A ') + str(night.day) + night.strftime(' %B') + ', 11:30 pm', self.letter(letters, customer.email)['text'])
        # A day off on the next day finds it, and leaves its own half hour to it.
        closed = self.change('bookings.close_time', {'resource_id': 'asha', 'starts_at': self.local(5, '00:00'), 'ends_at': self.local(6, '00:00')})
        self.assertEqual(closed.status_code, 200, closed.text)
        self.assertEqual([item['claim_id'] for item in closed.json()['booked']], [booking.claim()])
        self.assertEqual(self.starts(customer.free('asha-first', after)), set())
        # Cancelled, its first half hour is free, the second stays inside the day off: no start of 60 minutes fits at 23:30.
        self.assertEqual(booking.cancel(booking.opened().json()['cancel']).json()['code'], 'cancelled')
        free = {value.astimezone(ZONE).strftime('%H:%M') for value in self.starts(customer.free('asha-first', night))}
        self.assertIn('23:00', free)
        self.assertNotIn('23:30', free)
        refused = customer.checkout(customer.body('asha-first', 'phone', starts))
        self.assertEqual((refused.status_code, refused.json()['code']), (409, 'time_unavailable'))
        self.assertEqual(self.move(customer.book('asha-first', 'chat', self.local(7)), starts).json(), {'code': 'time_already_reserved'})

    def test_the_deadline_of_a_night_booking_passes_while_the_page_is_open(self):
        customer = Customer(self, language='en')
        customer.page()
        booking = customer.book('asha-long', 'chat', self.local(3, '02:00'))
        self.posted()
        starts = datetime.fromisoformat(self.local(3, '02:00'))
        self.same(booking.opened().json()['cancel']['full_until'], (starts - timedelta(hours=24)).isoformat())
        # The same booking with its start a day and a few seconds away: the page is read in time, the press comes after.
        soon = self.now() + timedelta(hours=24, seconds=6)
        self.slide(booking, soon.isoformat())
        read = booking.opened().json()['cancel']
        self.assertEqual((read['refund'], read['amount_paise'], read['free_move']), ('full', LONG_CHAT, True))
        time.sleep(max(0, (soon - timedelta(hours=24) - self.now()).total_seconds()) + .2)
        late = booking.cancel(read)
        self.assertEqual((late.status_code, late.json()['code'], late.json()['cancel']['refund'], late.json()['cancel']['amount_paise'],
                          late.json()['cancel']['free_move'], late.json()['booking_revision']), (409, 'cancel_changed', 'none', 0, True, 1))
        self.assertEqual((booking.row()['state'], self.to_do(booking)), ('confirmed', []))
        detail = self.room('bookings.detail', {'claim_id': booking.claim()})['cancellation']
        self.assertEqual(detail['if_customer'], {'verdict': 'move_or_nothing', 'refund_paise': 0})
        done = booking.cancel(late.json()['cancel'])
        self.assertEqual((done.status_code, done.json()['refund'], done.json()['amount_paise']), (200, 'none', 0))
        letter = self.letter(self.posted(), customer.email)
        self.assertNotIn('refund', letter['text'].lower())
        item, = self.to_do(booking)
        self.assertEqual((item['verdict'], item['refund_paise'], item['amount_paise']), ('no_refund', 0, LONG_CHAT))

    def test_the_adviser_moves_it_at_the_last_moment_and_the_customer_cancels(self):
        customer = Customer(self, language='hi')
        booking = customer.book('asha-first', 'google_meet', self.local(3))
        self.meetings_made()
        self.posted()
        self.slide(booking, (self.now() + timedelta(hours=3)).isoformat())
        self.assertEqual(booking.opened().json()['cancel']['refund'], 'none')
        new = self.local(2)
        moved = self.move(booking, new, asked_by='provider')
        self.assertEqual(moved.status_code, 200, moved.text)
        self.meetings_made()
        letter = self.letter(self.posted(), customer.email)
        self.assertNotRegex(letter['text'], '(?i)asked by|आशा जी ने')
        offer = booking.opened().json()
        self.assertEqual((offer['cancel']['refund'], offer['cancel']['amount_paise'], offer['receipt']['booking_revision']), ('full', FEE, 2))
        # A day from the move, or 24 hours before the new start: the later of the two.
        until, limit = datetime.fromisoformat(offer['cancel']['full_until']), datetime.fromisoformat(new) - timedelta(hours=24)
        self.assertGreaterEqual(until, limit)
        self.assertLessEqual(until, datetime.fromisoformat(new))
        self.assertGreaterEqual(until + timedelta(seconds=30), min(datetime.fromisoformat(new), self.now() + timedelta(hours=24)))
        # What the page read before the move no longer stands.
        old = booking.cancel({'refund': 'none', 'amount_paise': 0}, revision=1)
        self.assertEqual((old.status_code, old.json()['code'], old.json()['cancel']), (409, 'cancel_changed', offer['cancel']))
        self.assertEqual(booking.cancel(offer['cancel']).json()['revision'], 3)
        self.meetings_made()
        self.assertIn(FULL_REFUND['hi'], self.letter(self.posted(), customer.email)['text'])
        item, = self.to_do(booking)
        self.assertEqual((item['verdict'], item['refund_paise']), ('refund', FEE))

    def test_the_customer_s_own_late_move_ends_the_refund_for_good(self):
        customer = Customer(self)
        booking = customer.book('asha-first', 'chat', self.local(3))
        self.posted()
        self.slide(booking, (self.now() + timedelta(hours=5)).isoformat())
        self.assertEqual(self.move(booking, self.local(9), asked_by='visitor').status_code, 200)
        offer = booking.opened().json()['cancel']
        self.assertEqual(offer, {'refund': 'none', 'amount_paise': 0, 'full_until': None, 'free_move': False})
        detail = self.room('bookings.detail', {'claim_id': booking.claim()})['cancellation']
        self.assertEqual((detail['free_move'], detail['full_until'], detail['if_customer'], detail['if_provider']),
                         (False, None, {'verdict': 'no_refund', 'refund_paise': 0}, {'verdict': 'new_time_or_refund', 'refund_paise': FEE}))
        self.assertEqual(booking.cancel(offer).json()['refund'], 'none')
        letters = self.posted()
        self.assertNotIn('refund', ''.join(letter['text'].lower() for letter in letters if letter['to'] == [customer.email]))

    def test_a_part_already_given_back(self):
        customer = Customer(self, language='en')
        booking = customer.book('asha-first', 'phone', self.local(3))
        self.posted()
        booking.give_back(10000)
        seen = booking.opened().json()
        self.assertEqual((seen['receipt']['payment_state'], seen['receipt']['refunded_paise'], seen['cancel']['refund'], seen['cancel']['amount_paise']),
                         ('needs_attention', 10000, 'full', FEE - 10000))
        self.assertEqual(self.room('bookings.detail', {'claim_id': booking.claim()})['cancellation']['if_customer'],
                         {'verdict': 'refund', 'refund_paise': FEE - 10000})
        # The rest was given back while the page was open: what it showed is no longer owed.
        old = seen['cancel']
        booking.give_back(5000)
        changed = booking.cancel(old)
        self.assertEqual((changed.status_code, changed.json()['code'], changed.json()['cancel']['amount_paise']), (409, 'cancel_changed', FEE - 15000))
        self.assertEqual(booking.cancel(changed.json()['cancel']).json()['amount_paise'], FEE - 15000)
        item = next(item for item in self.to_do(booking) if 'cause' in item)
        self.assertEqual((item['amount_paise'], item['refund_seen_paise'], item['refund_paise'], item['verdict']), (FEE, 15000, FEE - 15000, 'refund'))
        # A part went back before, so "a full refund" would be untrue: the email says nothing of money, and the team does (085).
        self.assertNotIn('refund', self.letter(self.posted(), customer.email)['text'])
        # The rest follows, exactly what the cancellation owes and all of the payment with it: since 091 that closes the item by
        # itself. Any other refund leaves it to the master (RD-59; test_sql_joined_refunds).
        self.assertEqual(booking.opened().json()['cancelled'], {'refund': 'full', 'amount_paise': FEE - 15000})
        booking.give_back(FEE - 15000)
        self.assertEqual([item for item in self.to_do(booking) if 'cause' in item], [])
        again = booking.opened().json()
        self.assertEqual((again['receipt']['refunded_paise'], again['cancelled']), (FEE, {'refund': 'full', 'amount_paise': 0}))

    def test_everything_given_back_before_the_cancel(self):
        customer = Customer(self, language='en')
        booking = customer.book('asha-first', 'chat', self.local(3))
        self.posted()
        booking.give_back(FEE)
        offer = booking.opened().json()['cancel']
        # Nothing is left to give back, whatever the rule would say: the page says "Your payment was already returned."
        self.assertEqual((offer['refund'], offer['amount_paise']), ('full', 0))
        self.assertEqual(booking.cancel(offer).status_code, 200)
        self.assertNotIn('You will get', self.letter(self.posted(), customer.email)['text'])
        self.assertEqual([item for item in self.to_do(booking) if 'cause' in item], [])


class Intent(Joined):
    """What a person with bad intent could try where the parts meet. Nothing they send changes a fee, a rule, a channel or
    somebody else's booking, and nothing is left behind by the try."""

    def left(self):
        """What a refused try could leave: bookings, taken times, orders at the company, letters waiting."""
        return self.db.value("SELECT jsonb_build_array((SELECT count(*) FROM appointment_system.bookings),(SELECT count(*) FROM "
                             "appointment_system.slot_claims WHERE released_at IS NULL),(SELECT count(*) FROM appointment_system.payment_orders),"
                             "(SELECT count(*) FROM appointment_system.delivery_jobs));") + [len(self.pretend.orders)]

    def nothing(self, answer, status, code):
        self.assertEqual((answer.status_code, answer.json()['code']), (status, code), answer.text)
        self.assertEqual(self.left(), self.before)

    def test_another_way_s_fee(self):
        customer, starts = Customer(self), self.local(3, '15:00')
        customer.page()
        self.before = self.left()
        # The page names no fee, and one it adds is refused.
        body = customer.body('asha-long', 'phone', starts)
        for extra in ({'amount_paise': LONG_CHAT}, {'fee': LONG_CHAT}, {'fees': {'phone': 100}}, {'meeting_kind': 'chat'}):
            self.nothing(customer.checkout(body | extra), 422, 'invalid_request')
        # A call is held at the call's fee; the same request sent again as a chat is refused and changes nothing.
        call = customer.reserve('asha-long', 'phone', starts, promise=body['promise'])
        self.assertEqual(self.pretend.orders[call.order][1]['amount'], LONG_FEE)
        again = customer.checkout(call.body | {'meeting': 'chat', 'contact_channel': 'whatsapp'})
        self.assertEqual((again.status_code, again.json()['code']), (409, 'request_conflict'))
        self.assertEqual((call.row()['amount_paise'], call.row()['contact_channel']), (LONG_FEE, 'phone'))
        # The chat's smaller payment does not pay for the call, in either booking's name.
        other = Customer(self, phone='+919876500001', email='second@example.com')
        chat = other.reserve('asha-long', 'chat', self.local(4, '15:00'))
        self.assertEqual(self.pretend.orders[chat.order][1]['amount'], LONG_CHAT)
        chat.take()
        paid = chat.signed(chat.payment)
        for swapped in (paid | {'request_id': call.request}, paid | {'request_id': call.request, 'razorpay_order_id': call.order}):
            for browser in (customer, other):
                self.quiet()
                answer = browser.post('/api/checkout/verify-payment', swapped)
                self.assertNotEqual(answer.status_code, 200, answer.text)
        self.assertEqual((call.row()['state'], chat.row()['state']), ('held', 'held'))
        # A payment of the chat's amount against the call's own order never confirms it.
        call.take(amount=LONG_CHAT)
        answer = call.tell()
        self.assertNotEqual((answer.status_code, answer.json().get('receipt', {}).get('appointment_state')), (200, 'confirmed'), answer.text)
        self.assertNotEqual(call.row()['state'], 'confirmed')
        self.assertEqual(chat.tell().json()['receipt']['appointment_state'], 'confirmed')

    def test_an_old_promise_or_somebody_else_s(self):
        customer, starts = Customer(self), self.local(3)
        customer.page()
        old, before = self.promise('asha-first'), self.promise('asha-long')
        self.before = self.left()
        self.nothing(customer.checkout(customer.body('asha-first', 'chat', starts, promise=before)), 409, 'promise_changed')
        self.nothing(customer.checkout(customer.body('asha-first', 'chat', starts, promise='0' * 64)), 409, 'promise_changed')
        # Each thing a customer was told, changed one at a time: the page read before it books nothing.
        def service(settings):
            return next(item for item in settings['services'] if item['id'] == 'asha-first')
        changes = {
            'the fee of one way': lambda settings: service(settings).update(fees={'chat': 40000}),
            'the general fee': lambda settings: service(settings)['pricing'].update(amount_paise=50000),
            'the hours of the refund': lambda settings: next(item for item in settings['providers'] if item['id'] == 'asha')['cancellation'].update(hours=48),
            'how a call reaches them': lambda settings: settings['contact_rule'].update(phone=['whatsapp']),
        }
        for name, change in changes.items():
            with self.subTest(name):
                saved = self.saved('fees.save' if name.endswith('fee') or 'fee of' in name else 'website.save', change=change)
                self.assertEqual(saved.status_code, 200, saved.text)
                self.before = self.left()
                self.nothing(customer.checkout(customer.body('asha-first', 'chat', starts, promise=old)), 409, 'promise_changed')
                old = self.promise('asha-first')
        self.assertTrue(self.offered(starts))
        late = Customer(self, phone='+919876500004', email='late@example.com')
        self.assertEqual(late.reserve('asha-first', 'chat', starts, promise=old).row()['amount_paise'], 40000)

    def test_a_changed_channel(self):
        starts = self.local(3)
        customer, abroad = Customer(self), Customer(self, phone=ABROAD)
        for one in (customer, abroad):
            one.page()
        self.before = self.left()
        self.nothing(customer.checkout(customer.body('asha-first', 'chat', starts, contact_channel='phone')), 422, 'contact_unavailable')
        self.nothing(customer.checkout(customer.body('asha-first', 'google_meet', starts, contact_channel='whatsapp')), 422, 'contact_unavailable')
        self.nothing(abroad.checkout(abroad.body('asha-first', 'phone', starts, contact_channel='phone')), 422, 'contact_unavailable')
        self.nothing(customer.checkout(customer.body('asha-first', 'phone', starts, contact_channel='telegram')), 422, 'invalid_request')
        self.nothing(customer.checkout(customer.body('asha-first', 'in_person', starts)), 422, 'invalid_request')
        self.nothing(customer.checkout(customer.body('asha-first', 'phone', starts, email=None)), 422, 'invalid_details')
        # A booking's channel stays the one it was made with, whatever is saved later: the frozen rule judges a new number.
        booking = customer.book('asha-first', 'phone', starts, contact_channel='phone')
        self.assertEqual(self.saved(change=lambda settings: settings['contact_rule'].update(phone=['whatsapp', 'phone'])).status_code, 200)
        fix = {'reference': booking.request, 'expected_revision': 1, 'verification_confirmed': True, 'verified_payment_id': booking.payment['id']}
        for wrong, code in (({'phone': CUSTOMER_PHONE, 'email': None}, 'invalid_details'), ({'email': ''}, 'invalid_request')):
            answer = self.change('bookings.correct_contact', fix | wrong)
            self.assertIn(answer.json()['code'], (code, 'invalid_details'), answer.text)
        self.assertEqual((booking.row()['contact_channel'], booking.row()['email']), ('phone', customer.email))
        answer = self.change('bookings.correct_contact', fix | {'phone': ABROAD, 'email': customer.email})
        self.assertEqual(answer.status_code, 200, answer.text)
        # Her number is an American one now: under the rule she booked with she is called on WhatsApp.
        self.assertEqual((booking.row()['phone'], booking.row()['contact_channel']), (ABROAD, 'whatsapp'))

    def test_the_cancel_with_another_booking_s_proof(self):
        mine = Customer(self, email='first@example.com')
        theirs = Customer(self, phone='+919876500002', email='second@example.com')
        own = mine.book('asha-first', 'chat', self.local(3))
        victim = theirs.book('asha-long', 'google_meet', self.local(4, '15:00'))
        self.meetings_made()
        self.posted()
        offer = victim.opened().json()['cancel']
        self.assertEqual((offer['refund'], offer['amount_paise']), ('full', LONG_FEE))
        grant, _ = self.grant(mine)
        listed = mine.post('/api/booking/lookup/list', {'grant': grant})
        self.assertEqual(listed.status_code, 200, listed.text)
        self.assertNotIn(victim.request, listed.text)
        state = victim.row()

        def refused(answer, status, code):
            self.assertEqual((answer.status_code, answer.json()['code']), (status, code), answer.text)
            self.assertEqual(victim.row(), state)
            self.assertEqual((self.posted(), self.to_do(victim)), ([], []))
        # My code and her reference; my link and her reference; no proof; both proofs; her name and number.
        refused(victim_cancel(mine, victim, offer, {'grant': grant, 'request_id': victim.request}), 404, 'booking_not_found')
        refused(victim_cancel(mine, victim, offer, {'token': own.token(), 'request_id': victim.request}), 422, 'invalid_request')
        refused(victim_cancel(mine, victim, offer, {'request_id': victim.request}), 422, 'invalid_request')
        refused(victim_cancel(mine, victim, offer, {'token': own.token(), 'grant': grant, 'request_id': own.request}), 422, 'invalid_request')
        refused(victim_cancel(mine, victim, offer, {'full_name': victim.body['full_name'], 'phone': victim.body['phone']}), 422, 'invalid_request')
        # Her link with one letter changed, my link's seal on her booking, her booking's next link.
        head, key, body, seal = own.token().split('.')
        her = victim.token().split('.')
        refused(victim_cancel(mine, victim, offer, {'token': '.'.join((head, key, her[2], seal))}), 404, 'link_unavailable')
        refused(victim_cancel(mine, victim, offer, {'token': '.'.join(her[:3] + [seal])}), 404, 'link_unavailable')
        refused(victim_cancel(mine, victim, offer, {'token': self.links.token(victim.id, state['link_epoch'] + 1)}), 404, 'link_unavailable')
        # My grant in another browser is nothing.
        refused(victim_cancel(theirs, victim, offer, {'grant': grant, 'request_id': own.request}), 410, 'lookup_expired')
        self.assertEqual(own.row()['state'], 'confirmed')
        # The offer of my own small booking does not cancel hers, nor hers mine: what was shown must be true of the booking.
        self.assertEqual(own.opened().json()['cancel']['amount_paise'], FEE)
        lied = own.cancel(offer)
        self.assertEqual((lied.status_code, lied.json()['code'], lied.json()['cancel']['amount_paise']), (409, 'cancel_changed', FEE))
        # Her corrected number closes the link and the code that knew the old one.
        old = victim.token()
        code, _ = self.grant(theirs)
        answer = self.change('bookings.correct_contact', {'reference': victim.request, 'expected_revision': state['revision'], 'phone': '+919876500003',
                                                          'email': theirs.email, 'verification_confirmed': True, 'verified_payment_id': victim.payment['id']})
        self.assertEqual(answer.status_code, 200, answer.text)
        state = victim.row()
        self.quiet()
        refused(theirs.post('/api/booking/cancel', cancel_body(victim, offer, {'grant': code, 'request_id': victim.request})), 404, 'booking_not_found')
        refused(theirs.post('/api/booking/cancel', cancel_body(victim, offer, {'token': old})), 404, 'link_unavailable')
        # The letter that follows the correction carries the one that works.
        self.assertEqual(victim.cancel(offer).json()['code'], 'cancelled')

    def test_the_name_and_number_form(self):
        customer = Customer(self)
        booking = customer.book('asha-first', 'phone', self.local(3))
        customer.context()
        answer = customer.post('/api/booking/details', {'full_name': customer.name, 'phone': customer.phone})
        self.assertEqual((answer.status_code, answer.json()['code']), (409, 'lookup_by_code'))
        self.assertEqual(set(answer.json()), {'code', 'message'})
        answer = customer.post('/api/booking/details', {'full_name': 'Nobody At All', 'phone': '+919876500009'})
        self.assertEqual((answer.status_code, answer.json()['code']), (409, 'lookup_by_code'), 'the same, known or not')
        # Straight at the database, as a website's own login could: the same answer, and never what cancelling would mean.
        self.assertNotIn(booking.request, answer.text)

    def test_a_client_s_key_learns_nothing_about_who(self):
        customer = Customer(self)
        booking, other = customer.book('asha-first', 'chat', self.local(3)), customer.book('asha-first', 'phone', self.local(4))
        self.posted()
        claims = [one.claim() for one in (booking, other)]
        booking.cancel(booking.opened().json()['cancel'])
        self.change('bookings.cancel', {'claim_id': claims[1], 'expected_revision': 1, 'asked_by': 'visitor'})
        self.posted()
        owner = Session(Person('client_owner'))
        details = [self.room('bookings.detail', {'claim_id': claim}, session=owner) for claim in claims]
        for detail in details:
            text = json.dumps(detail)
            for word in ('cancelled_online', 'asked_by', 'customer:online', 'verdict', 'refund_paise', 'Cancelled online'):
                self.assertNotIn(word, text)
        # Cancelled by the customer or by the team for the customer: the same members, so the difference tells nothing either.
        self.assertEqual(*[sorted(detail) for detail in details])
        for action, body in (('bookings.range', {'day': str(datetime.fromisoformat(self.local(3)).date())}), ('payments.list', {}), ('site.state', {})):
            text = json.dumps(self.room(action, body, session=owner))
            for word in ('cancelled_online', 'asked_by', 'customer:online', 'verdict', 'refund_paise', 'Cancelled online'):
                self.assertNotIn(word, text, action)
        master = [self.room('bookings.detail', {'claim_id': claim}) for claim in claims]
        self.assertEqual([detail['cancellation']['asked_by'] for detail in master], ['visitor', 'visitor'])
        # A client's key neither names who asked, nor cancels ahead of the start, nor writes the master's own settings.
        third = customer.book('asha-first', 'chat', self.local(5))
        for body, status in (({'asked_by': 'visitor'}, 403), ({}, 409)):
            answer = self.change('bookings.cancel', {'claim_id': third.claim(), 'expected_revision': 1} | body, session=owner)
            self.assertEqual(answer.status_code, status, answer.text)
        self.assertEqual(third.row()['state'], 'confirmed')


def cancel_body(booking, offer, proof):
    return {'operation_id': str(uuid4()), 'revision': booking.row()['revision'], 'refund': offer['refund'], 'amount_paise': offer['amount_paise']} | proof


def victim_cancel(customer, booking, offer, proof):
    """`customer` presses cancel with this proof, saying what `booking`'s own page would show."""
    customer.site.quiet()
    return customer.post('/api/booking/cancel', cancel_body(booking, offer, proof))

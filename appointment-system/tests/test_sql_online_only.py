"""rc.3, `payment.online_only` (087 `public_read_route_choices`; docs/format-3-payments.md, "Online only"): while a person's
switch is on, no booking of hers is made without payment, on a real database. With online payment off, not ready or without
an account she is closed in every way: the read says `booking: false`, no promise, no opening and no free time, and the
checkout refuses whatever the request names. Other people, and the bookings already made, are untouched. All invented."""
from tools.checks.sql_target import literal
from .settings_v3_cases import provider
from .sql_public_read import READER
from .sql_settings_v3 import ABSENT, WEB
from .test_sql_meet_v3 import MeetV3Fixture
from .test_sql_owed_p3_accounts import AccountFixture

ONLY = {'online': True, 'online_only': True}


class Choices(AccountFixture):
    def choices(self, payment, site=True):
        return self.db.value('SELECT to_jsonb(appointment_system.public_read_route_choices(' + literal({'site': {'online_payment': site}}) +
                             '::jsonb,' + literal({'id': 'asha', 'payment': payment}) + '::jsonb));')

    def test_the_switch_leaves_online_or_nothing_and_absent_or_off_is_today_s_answer(self):
        for site, payment, today, only in (
                (True, {'online': True}, ['online'], ['online']),
                (True, {'online': True, 'direct': False}, ['online'], ['online']),
                (True, {'online': True, 'direct': True}, ['online', 'direct'], ['online']),
                (False, {'online': True}, ['direct'], []),
                (False, {'online': True, 'direct': True}, ['direct'], []),
                (True, {'online': False}, ['direct'], []),
                (True, {'online': False, 'direct': True}, ['direct'], []),
                (False, {'online': False}, ['direct'], [])):
            with self.subTest(site=site, payment=payment):
                self.assertEqual(self.choices(payment, site), today)
                self.assertEqual(self.choices(payment | {'online_only': False}, site), today)
                self.assertEqual(self.choices(payment | {'online_only': True}, site), only)


class OnlineOnly(AccountFixture):
    """Asha takes online payment only; Bina is any other person of the website, who may also be paid at the visit."""

    def setUp(self):
        super().setUp()
        self.switch(True)
        self.payment('bina', direct=True)

    def payment(self, who, **changes):
        for entry in self.document['providers']:
            if entry['id'] == who:
                entry['payment'] = entry['payment'] | changes
        self.save_document()

    def switch(self, on):
        self.payment('asha', online_only=on)

    def site(self, on):
        self.document['site']['online_payment'] = on
        self.save_document()

    def save_document(self):
        self.assertTrue(self.save(self.document, reason='Synthetic change')['saved'])

    def openings(self):
        return self.db.value('SELECT appointment_system.public_openings();', role=READER)['providers']

    def route_promise(self, route, who='asha'):
        return self.db.value('SELECT appointment_system.booking_promise_route(' + ','.join(map(literal, (who, who + '-first', route))) + ');')

    def request(self, promise, route=ABSENT, *, verdict='verified', **changes):
        draft = self.draft(promise=promise, payment=route, **changes)
        if verdict is not ABSENT:
            draft['payload']['turnstile'] = verdict
        return draft

    def range(self, who='asha'):
        return self.db.value('SELECT appointment_system.available_times_range(' + literal(who + '-first') + ',' + literal(str(self.day)) +
                             '::date,7,1);', role=WEB)

    def open_again(self):
        self.assertTrue(self.provider('asha')['booking'])
        self.assertEqual(self.provider('asha')['payment'], 'online')
        self.assertIn('asha', self.openings())
        self.assertEqual(self.available()['day'], 'open')

    def closed_in_every_way(self, *promises):
        read = self.provider('asha')
        self.assertIs(read['booking'], False)
        self.assertEqual((read['payment'], read['direct_note'], read['cancellation']), (None, None, {'rule': 'talk', 'hours': None}))
        self.assertNotIn('payments', read)
        self.assertEqual([(item['promise'], 'promises' in item) for item in read['services']], [(None, False)] * len(read['services']))
        self.assertNotIn('asha', self.openings())
        self.assertEqual(self.available(), {'code': 'service_unavailable'})
        self.assertEqual(self.range(), {'code': 'service_unavailable'})
        for route in ('online', 'direct'):
            self.assertIsNone(self.route_promise(route))
        self.assertIsNone(self.promise())
        # Whatever a request says: her promises from before, another person's, any route or none, the check passed.
        for promise in (*promises, self.promise('bina', 'bina-first'), 'a' * 64):
            for route in ('online', 'direct', ABSENT):
                with self.subTest(promise=promise[:6], route=route):
                    # Her account in the host's ready list, and (for the visit) no list at all.
                    self.refused_booking(self.request(promise, route), 'service_unavailable', account=route != 'direct')

    def digests(self):
        return [self.db.scalar('SELECT appointment_system.settings_digest(' + literal(promise) + '::jsonb);')
                for promise in (self.route_promise('online'), self.route_promise('direct')) if promise]

    def test_while_online_payment_works_she_is_booked_online_and_never_otherwise(self):
        self.open_again()
        self.assertNotIn('payments', self.provider('asha'))
        self.assertIsNone(self.route_promise('direct'))
        self.refused_booking(self.request(self.promise(), 'direct'), 'option_unavailable')
        self.assertEqual(self.booking(self.reserve(self.request(self.promise()))['booking_id'])['payment_method'], 'online')

    def test_the_website_s_online_payment_off(self):
        # A page opened while she still took both kinds holds a promise of each.
        self.payment('asha', online_only=False, direct=True)
        before = self.digests()
        self.assertEqual(len(before), 2)
        self.payment('asha', online_only=True, direct=False)
        self.site(False)
        self.closed_in_every_way(*before)
        # Another person is booked as before, paid at the visit.
        self.assertTrue(self.provider('bina')['booking'])
        booked = self.reserve(self.request(self.promise('bina', 'bina-first'), service_id='bina-first'), account=False)
        self.assertEqual(booked['code'], 'reserved', booked)
        self.assertEqual(self.booking(booked['booking_id'])['payment_method'], 'direct')
        self.site(True)
        self.open_again()

    def test_without_the_switch_the_same_website_books_unpaid_as_today(self):
        self.switch(False)
        self.site(False)
        self.assertEqual((self.provider('asha')['booking'], self.provider('asha')['payment']), (True, 'direct'))
        booked = self.reserve(self.request(self.promise()), account=False)
        self.assertEqual(self.booking(booked['booking_id'])['state'], 'confirmed')

    def test_no_account_one_that_waits_and_one_with_a_problem(self):
        before = self.digests()
        self.assertTrue(self.db.scalar("SELECT appointment_system.api_note_provider_payment_problem('asha','SyntheticMerchant','test','fixture',"
                                       "'credentials_refused');", role='abs_worker') == 't')
        self.closed_in_every_way(*before)
        self.connect_account('asha')
        self.open_again()
        self.retire('asha')
        self.closed_in_every_way(*before)
        self.assertEqual(self.configure('asha', 'AshaWaiting1', None)['code'], 'waiting')
        self.closed_in_every_way(*before)
        self.configure('asha', 'AshaWaiting1', 'v2')
        self.open_again()

    def test_the_website_s_account_not_ready(self):
        self.payment('asha', account='website')
        self.closed_in_every_way(*self.digests())
        self.configure('*', 'WebsiteMerchant1', 'fixture')
        self.open_again()
        self.retire('*')
        self.closed_in_every_way()

    def test_an_account_the_host_does_not_know_never_becomes_an_unpaid_booking(self):
        # The database says ready, the host has no key: the checkout refuses, it never falls back.
        answer = self.reserve(self.request(self.promise()), account=False)
        self.assertEqual(answer['code'], 'payment_not_configured')
        self.assertEqual(self.bookings(), 0)

    def test_a_held_booking_is_still_paid_and_confirmed_after_the_switch_goes_off(self):
        booking = self.held_booking()
        context = self.booking(booking)['context_id']
        self.site(False)
        self.assertFalse(self.provider('asha')['booking'])
        pair = literal(context) + ',' + literal(booking)
        self.assertEqual(self.db.scalar('SELECT appointment_system.start_order_creation(' + pair + ');', role=WEB), 't')
        self.assertEqual(self.db.scalar('SELECT appointment_system.record_order_creation(' + pair + ",'SyntheticMerchant','test','fixture','order_h');",
                                        role=WEB), 'ready')
        self.assertEqual(self.db.scalar('SELECT appointment_system.observe_payment(' + pair + ",'SyntheticMerchant','test','fixture','pay_h','order_h','" +
                                        'a' * 64 + "','captured',60000,'INR',0,true);", role=WEB), 'confirmed')


class AlreadyMade(MeetV3Fixture):
    """What the staff do with bookings already made is what it was, while she takes no new one."""

    def claim(self, item):
        return self.db.scalar('SELECT id::text FROM appointment_system.slot_claims WHERE booking_id=' + literal(item['booking']) +
                              ' AND released_at IS NULL;')

    def test_an_unpaid_and_a_paid_booking_are_moved_and_cancelled_as_before(self):
        self.calendar('asha')
        paid = self.paid()
        self.document['providers'][0]['payment'] = provider()['payment'] | {'direct': True}
        self.use(self.document)
        draft = self.draft(start=self.at('10:00', self.local_day(3)), payment='direct', promise=self.db.scalar(
            "SELECT appointment_system.settings_digest(appointment_system.booking_promise_route('asha','asha-first','direct'));"))
        draft['payload']['turnstile'] = 'verified'
        other = {'booking': self.reserve(draft, account=False)['booking_id']}
        other['claim'] = self.claim(other)
        self.assertEqual([self.booking(item['booking'])['payment_method'] for item in (paid, other)], ['online', 'direct'])
        rows = [self.booking(item['booking']) for item in (paid, other)]
        self.document['providers'][0] = provider(payment=provider()['payment'] | ONLY)
        self.document['site']['online_payment'] = False
        self.use(self.document)
        self.assertIsNone(self.promise())
        self.assertEqual([self.booking(item['booking']) for item in (paid, other)], rows)
        for item in (paid, other):
            with self.subTest(method=self.booking(item['booking'])['payment_method']):
                self.assertEqual(self.move(item, '11:00')['code'], 'rescheduled')
                moved = self.booking(item['booking'])
                self.assertEqual(self.cancel(item | {'claim': self.claim(item)}, revision=moved['revision'])['code'], 'cancelled')

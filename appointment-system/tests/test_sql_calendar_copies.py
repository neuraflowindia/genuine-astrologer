"""Chats and audio calls in her Google Calendar (migration 093) on a real database, all invented.

One provider whose service is a chat or an audio call, booked and paid for as a customer does. Nothing is queued while no
calendar is connected; connected, every confirmed one gets a private copy that follows the booking (a move, a new contact, a
cancellation), and the ones already booked get theirs the moment she connects. What Google is told is `test_provider_talk`;
the whole way with the real worker is `test_sql_meet_v3_dispatch.TalkDispatchSQL`.
"""
from uuid import uuid4

from tools.checks.sql_target import literal
from .settings_v3_cases import base, provider, service
from .sql_settings_v3 import WEB, booking_profile
from .test_sql_format_3_gains import LOGINS, ConvertedFixture
from .test_sql_meet_v3 import MEET, NOTIFY, MeetV3Fixture
from .test_sql_ways_contact import ABROAD, HOME, RULE

NEW = ('calendar_copy', 'calendar_copy_snapshot', 'queue_calendar_copies')
JOBS = ("SELECT coalesce(jsonb_agg(jsonb_build_array(kind,booking_revision,state) ORDER BY booking_revision,kind),'[]'::jsonb) "
        "FROM appointment_system.delivery_jobs WHERE recipient_role='calendar'")
CREATE, REMOVE = 'booking_calendar', 'booking_cancelled'


class CopiesFixture(MeetV3Fixture):
    """Asha talks by chat and audio call. Her calendar is declared, as an installation declares it; nobody connected it yet."""

    def setUp(self):
        super().setUp()
        self.orders = 0
        self.website()
        self.declare('asha', 'bina')
        self.resources('calendar_asha', 'calendar_bina')

    def website(self, meetings=('chat', 'phone'), **members):
        self.document = base() | {'contact_rule': RULE} | members
        self.document['services'] = [service(meetings=list(meetings))]
        self.use(self.document)

    def paid(self, **changes):
        # Chats and calls need no calendar, so none is arranged for the checkout (MeetV3Fixture.paid does for a Meet).
        return super(MeetV3Fixture, self).paid(**changes)

    def made(self, meeting='chat', local='10:00', days=2, **changes):
        """A paid booking; `payment` is what a correction of it names."""
        self.orders += 1
        order, payment = 'order_c' + str(self.orders), 'pay_c' + str(self.orders)
        return self.paid(meeting=meeting, start=self.at(local, self.local_day(days)), order=order, payment=payment, **changes) | {'payment': payment}

    def copies(self, made=None):
        return self.db.value(JOBS + ('' if made is None else ' AND booking_id=' + literal(made['booking'])) + ';')

    def payload(self, made, kind=CREATE, revision=1):
        return self.job_row(self.calendar_job(made, kind, revision))['payload']

    def snapshot(self, made):
        return self.db.value('SELECT appointment_system.booking_snapshot(' + literal(made['booking']) + ');')

    def saved(self, name='asha'):
        self.assertEqual(self.connect(name), {'code': 'saved', 'resource': 'calendar_' + name})

    def bind_worker(self, digest='b' * 64):
        self.db.scalar("SELECT appointment_system.configure_worker_release(" + literal(digest) + ');')


class Queued(CopiesFixture):
    def test_nothing_is_queued_until_her_calendar_is_connected(self):
        chat, call = self.made(), self.made('phone', '11:15')
        self.assertEqual(self.move(chat, '11:00', day=self.local_day(3))['code'], 'rescheduled')
        self.assertEqual(self.cancel(call)['code'], 'cancelled')
        self.assertEqual(self.copies(), [])
        # Nor without a calendar of hers at all.
        self.forget_calendars()
        self.assertEqual(self.cancel(self.made(days=4))['code'], 'cancelled')
        self.assertEqual(self.copies(), [])

    def test_each_confirmed_one_gets_one_copy_that_says_how_the_customer_is_reached(self):
        self.saved()
        for meeting, local, asked, channel in (('chat', '10:00', None, 'whatsapp'), ('phone', '11:15', None, 'phone')):
            with self.subTest(meeting=meeting):
                made = self.made(meeting, local)
                self.assertEqual(self.copies(made), [[CREATE, 1, 'pending']])
                self.assertEqual(self.payload(made), self.snapshot(made) | {'contact_channel': channel})
                self.assertEqual(self.payload(made)['service_snapshot']['meeting'], meeting)
        # Without a rule of the website's own a booking names no way, and the copy says none.
        self.document.pop('contact_rule')
        self.use(self.document)
        plain = self.made('phone', days=3)
        self.assertEqual(self.payload(plain), self.snapshot(plain))

    def test_a_held_booking_that_is_never_paid_gets_none(self):
        self.saved()
        answer = self.reserve(self.draft(meeting='chat'))
        self.assertEqual(answer['code'], 'reserved')
        self.assertEqual(self.copies(), [])

    def test_a_move_takes_the_old_copy_out_and_queues_the_new_one(self):
        self.saved()
        chat = self.made()
        before = self.payload(chat)
        self.assertEqual(self.move(chat, '11:00')['code'], 'rescheduled')
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'pending'], [REMOVE, 1, 'pending'], [CREATE, 2, 'pending']])
        self.assertEqual(self.payload(chat, REMOVE), before)
        after = self.payload(chat, revision=2)
        self.assertEqual(after, self.snapshot(chat) | {'contact_channel': 'whatsapp'})
        self.assertNotEqual(after['starts_at'], before['starts_at'])

    def test_a_cancellation_takes_it_out_and_an_unsent_one_is_let_go_at_its_turn(self):
        self.saved()
        call = self.made('phone')
        before = self.payload(call)
        self.assertEqual(self.cancel(call)['code'], 'cancelled')
        self.assertEqual(self.copies(call), [[CREATE, 1, 'pending'], [REMOVE, 1, 'pending']])
        self.assertEqual(self.payload(call, REMOVE), before)
        job = self.take(call)
        self.assertTrue(job['obsolete'], 'the worker looks for its entry and makes none')
        self.assertTrue(self.deliver(job, 'obsolete'))
        self.assertEqual(self.copies(call), [[CREATE, 1, 'suppressed'], [REMOVE, 1, 'pending']])

    def test_a_corrected_contact_replaces_the_copy_with_the_way_that_holds_now(self):
        self.saved()
        call = self.made('phone', phone=HOME)
        self.assertEqual(self.payload(call)['contact_channel'], 'phone')
        answer = self.staff('studio_support_change', str(uuid4()), call['draft']['request'], 1, 'contact_correction', 'Synthetic correction',
                            call['payment'], 'corrected@example.test', ABROAD)
        self.assertEqual((answer['code'], answer['revision']), ('contact_corrected', 2), answer)
        self.assertEqual(self.copies(call), [[CREATE, 1, 'pending'], [REMOVE, 1, 'pending'], [CREATE, 2, 'pending']])
        self.assertEqual((self.payload(call, REMOVE)['contact_channel'], self.payload(call, revision=2)['contact_channel']), ('phone', 'whatsapp'))

    def test_one_that_never_had_a_copy_leaves_nothing_to_take_out(self):
        """Connected without the look back of 093 (as before this release): the booking has no copy, so its move makes the new
        one only, and its cancellation takes out just that."""
        chat = self.made()
        self.calendar('asha')
        self.assertEqual(self.move(chat, '11:00')['code'], 'rescheduled')
        self.assertEqual(self.copies(chat), [[CREATE, 2, 'pending']])
        self.assertEqual(self.cancel(chat, revision=2)['code'], 'cancelled')
        self.assertEqual(self.copies(chat), [[CREATE, 2, 'pending'], [REMOVE, 2, 'pending']])

    def test_an_approval_that_ended_keeps_the_copies_waiting(self):
        self.saved()
        self.db.sql("UPDATE appointment_system.google_resource_grants SET last_error_code='google_reconnect_required' WHERE owner_role='doctor-asha';")
        chat = self.made()
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'pending']])


class Connecting(CopiesFixture):
    def test_the_coming_ones_get_their_copy_at_once_and_nothing_else_does(self):
        self.website(('chat', 'phone', 'google_meet'))
        chat, call, gone, past = self.made(), self.made('phone', '11:15'), self.made(days=3), self.made(days=4)
        self.assertEqual(self.cancel(gone)['code'], 'cancelled')
        self.db.sql("UPDATE appointment_system.bookings SET starts_at=clock_timestamp()-interval '1 hour',ends_at=clock_timestamp()-interval '15 minutes',"
                    "created_at=clock_timestamp()-interval '1 day',hold_expires_at=clock_timestamp()-interval '23 hours' "
                    'WHERE id=' + literal(past['booking']) + ';')
        held = self.reserve(self.draft(meeting='chat', start=self.at('10:00', self.local_day(5))))
        self.assertEqual(held['code'], 'reserved')
        self.assertEqual(self.copies(), [])
        self.saved()
        for made in (chat, call):
            self.assertEqual(self.copies(made), [[CREATE, 1, 'pending']])
        self.assertEqual(len(self.copies()), 2, 'not the cancelled, the past or the unpaid one')
        self.assertEqual(self.payload(chat), self.snapshot(chat) | {'contact_channel': 'whatsapp'})
        video = self.made('google_meet', days=6)
        self.assertEqual(self.copies(video), [[CREATE, 1, 'pending']])
        # Approved a second time: nothing is queued twice, and what was made stays made.
        self.assertTrue(self.deliver_copy(self.take(chat)))
        self.saved()
        self.assertEqual((self.copies(chat), self.copies(call), len(self.copies())), ([[CREATE, 1, 'completed']], [[CREATE, 1, 'pending']], 3))

    def deliver_copy(self, job):
        return self.worker.finish_google_delivery(job, 'done', self.event(job), None, None, 15)

    def test_only_her_own_bookings_get_a_copy_in_her_calendar(self):
        self.document['providers'].append(provider('bina', names={'hi': 'बीना जी', 'en': 'Bina ji'}))
        self.document['services'].append(service('bina-first', 'bina', meetings=['chat', 'phone']))
        self.use(self.document)
        self.fill('bina', booking_profile())
        self.connect_account('bina', 'SyntheticMerchantBina')
        hers = self.made()
        self.orders += 1
        draft = self.draft(service_id='bina-first', meeting='chat', promise=self.promise('bina', 'bina-first'))
        answer = self.reserve(draft)
        self.assertEqual(answer['code'], 'reserved', answer)
        self.db.sql("UPDATE appointment_system.bookings SET state='confirmed' WHERE id=" + literal(answer['booking_id']) + ';')
        other = {'booking': answer['booking_id']}
        self.assertEqual(self.copies(), [])
        self.saved('bina')
        self.assertEqual((self.copies(hers), self.copies(other)), ([], [[CREATE, 1, 'pending']]))
        self.saved('asha')
        self.assertEqual((self.copies(hers), self.copies(other)), ([[CREATE, 1, 'pending']], [[CREATE, 1, 'pending']]))

    def test_binding_the_worker_looks_back_for_a_calendar_connected_before(self):
        chat = self.made()
        self.bind_worker()
        self.assertEqual(self.copies(), [], 'no calendar is connected')
        self.calendar('asha')
        self.assertEqual(self.copies(), [])
        self.bind_worker()
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'pending']])
        self.assertEqual(self.payload(chat)['contact_channel'], 'whatsapp')
        self.bind_worker('c' * 64)
        self.assertEqual(self.copies(), [[CREATE, 1, 'pending']])

    def stopped(self, job, code='job_attempt_limit'):
        """As the worker leaves one after its last try, or an earlier release's worker, which knows no such copies."""
        self.db.sql("UPDATE appointment_system.delivery_jobs SET state='needs_review',attempts=20,lease_token=NULL,lease_expires_at=NULL,last_error_code=" +
                    literal(code) + ' WHERE id=' + literal(job) + ';')

    def tries(self, job):
        return self.db.value("SELECT jsonb_build_array(state,attempts) FROM appointment_system.delivery_jobs WHERE id=" + literal(job) + ';')

    def test_connecting_again_starts_the_copies_that_ran_out_of_tries_afresh(self):
        self.saved()
        chat, call, other, gone = self.made(), self.made('phone', '11:15'), self.made(days=3), self.made(days=4)
        self.assertTrue(self.deliver_copy(self.take(gone)))
        self.assertEqual(self.cancel(gone)['code'], 'cancelled')
        ids = [self.calendar_job(*each) for each in ((chat, CREATE, 1), (call, CREATE, 1), (other, CREATE, 1), (gone, REMOVE, 1))]
        self.stopped(ids[0])
        self.stopped(ids[1], 'google_calendar_binding_invalid')
        self.stopped(ids[2], 'google_event_mismatch')
        self.stopped(ids[3])
        self.saved()
        self.assertEqual([self.tries(job) for job in ids], [['pending', 0], ['pending', 0], ['needs_review', 20], ['pending', 0]],
                         'one that Google itself contradicts waits for a person')
        self.assertTrue(self.deliver_copy(self.take(chat)))

    def test_binding_the_worker_takes_up_what_an_earlier_one_could_not_do(self):
        self.saved()
        chat, call = self.made(), self.made('phone', '11:15')
        self.assertTrue(self.deliver_copy(self.take(call)))
        self.assertEqual(self.move(call, '11:15', day=self.local_day(3))['code'], 'rescheduled')
        ids = [self.calendar_job(*each) for each in ((chat, CREATE, 1), (call, REMOVE, 1), (call, CREATE, 2))]
        for job in ids:
            self.stopped(job, 'google_calendar_binding_invalid')
        self.bind_worker()
        self.assertEqual([self.tries(job) for job in ids], [['pending', 0]] * 3)
        self.assertEqual(len(self.copies()), 4)

    def test_a_refused_consent_looks_at_nothing(self):
        self.made()
        attempt = self.consented('asha')
        self.db.sql("UPDATE appointment_system.google_resources SET revision=revision+1 WHERE resource='calendar_asha';")
        answer = self.company._call('SELECT appointment_system.finish_resource_consent(%s,%s,%s,%s)', ('company', self.token, self.csrf, attempt))
        self.assertEqual(answer['code'], 'consent_changed')
        self.assertEqual(self.copies(), [])

    def test_a_booking_paid_while_she_connects_is_never_missed(self):
        """Either order: the payment first, its confirmation not committed yet; or the connection first."""
        finish = ("SELECT appointment_system.finish_resource_consent('company'," + literal(self.token) + ',' + literal(self.csrf) + ',')
        for first in ('payment', 'connection'):
            with self.subTest(first=first):
                self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')
                self.forget_calendars()
                self.declare('asha')
                self.resources('calendar_asha')
                attempt = finish + literal(self.consented('asha')) + ');'
                draft = self.draft(meeting='chat')
                booking = self.reserve(draft)['booking_id']
                pair, order = literal(draft['context']) + ',' + literal(booking), 'order_' + first
                self.assertEqual(self.db.scalar('SELECT appointment_system.start_order_creation(' + pair + ');', role=WEB), 't')
                self.assertEqual(self.db.scalar('SELECT appointment_system.record_order_creation(' + pair + ",'SyntheticMerchant','test','fixture'," +
                                                literal(order) + ');', role=WEB), 'ready')
                payment = ('SELECT appointment_system.observe_payment(' + pair + ",'SyntheticMerchant','test','fixture'," + literal('pay_' + first) + ',' +
                           literal(order) + ",'" + 'a' * 64 + "','captured',60000,'INR',0,true);")
                roles = {payment: WEB, attempt: 'abs_company'}
                one, two = (payment, attempt) if first == 'payment' else (attempt, payment)
                thread, outcome = self.holding(one, role=roles[one])
                answer = self.db.sql(two, role=roles[two])
                self.committed(thread, outcome)
                self.assertIn('saved' if two is attempt else 'confirmed', answer.stdout)
                self.assertEqual(self.copies({'booking': booking}), [[CREATE, 1, 'pending']])

    def test_one_moved_or_cancelled_while_she_connects_has_the_copy_that_holds(self):
        """Either order again: whichever comes second sees what the first one did."""
        finish = ("SELECT appointment_system.finish_resource_consent('company'," + literal(self.token) + ',' + literal(self.csrf) + ',')
        for change, first, expected in (('move', True, [[CREATE, 2, 'pending']]),
                                        ('move', False, [[CREATE, 1, 'pending'], [REMOVE, 1, 'pending'], [CREATE, 2, 'pending']]),
                                        ('cancel', True, []),
                                        ('cancel', False, [[CREATE, 1, 'pending'], [REMOVE, 1, 'pending']])):
            with self.subTest(change=change, first=first):
                self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')
                self.forget_calendars()
                self.declare('asha')
                self.resources('calendar_asha')
                attempt = finish + literal(self.consented('asha')) + ');'
                chat = self.made()
                changed = (self.move_statement(chat, '11:00') if change == 'move' else
                           self.statement('studio_appointment_cancel', str(uuid4()), chat['claim'], 1, 'Synthetic cancellation'))
                one, two = (changed, attempt) if first else (attempt, changed)
                thread, outcome = self.holding(one, role='abs_company')
                answer = self.db.sql(two, role='abs_company')
                self.committed(thread, outcome)
                self.assertIn('saved' if first else {'move': 'rescheduled', 'cancel': 'cancelled'}[change], answer.stdout)
                self.assertEqual(sorted(self.copies(chat)), sorted(expected))


class Finished(CopiesFixture):
    def setUp(self):
        super().setUp()
        self.saved()

    def finish(self, job, state='done', *, event=None, meet=None, error=None):
        event = self.event(job) if event is None and job['kind'] == CREATE and state in ('done', 'waiting') else event
        return self.worker.finish_google_delivery(job, state, event, meet, error, 15)

    def test_a_made_copy_is_done_and_nothing_else_follows(self):
        for meeting, local in (('chat', '10:00'), ('phone', '11:15')):
            with self.subTest(meeting=meeting):
                made = self.made(meeting, local, email='visitor@example.test')
                count = 'SELECT count(*) FROM appointment_system.delivery_jobs WHERE booking_id=' + literal(made['booking']) + ';'
                receipt = 'SELECT appointment_system.booking_receipt_facts(b,b.created_at) FROM appointment_system.bookings b WHERE id=' + literal(made['booking']) + ';'
                acknowledgement = ("SELECT jsonb_agg(jsonb_build_array(recipient_role,state,next_attempt_at)) FROM appointment_system.delivery_jobs "
                                   "WHERE kind='booking_ack' AND booking_id=" + literal(made['booking']) + ';')
                before = [self.db.scalar(count), self.db.value(receipt), self.db.value(acknowledgement)]
                job = self.take(made)
                self.assertTrue(self.finish(job))
                row = self.job_row(job['id'])
                self.assertEqual((row['state'], row['provider_id'], row['last_error_code']), ('completed', self.event(job), None))
                self.assertEqual(self.meetings(made), [])
                # No "meeting ready" row for a sheet, no email released or queued: the customer's messages never waited for it.
                self.assertEqual([self.db.scalar(count), self.db.value(receipt), self.db.value(acknowledgement)], before)
                self.assertEqual(before[1]['meeting_state'], 'not_created')

    def test_no_meet_no_waiting_and_only_its_own_event(self):
        chat = self.made()
        job = self.take(chat)
        before = self.written(chat)
        for refused in (dict(meet=MEET), dict(state='waiting'), dict(event='c' * 32), dict(state='done', event='')):
            with self.subTest(**refused):
                self.assertFalse(self.finish(job, **refused))
        self.assertFalse(self.finish(job, 'obsolete'), 'the booking still stands')
        self.assertEqual(self.written(chat), before)
        self.assertTrue(self.finish(job))

    def test_it_must_stand_on_her_own_declared_calendar(self):
        chat = self.made()
        job = self.take(chat)
        before = self.written(chat)
        self.install(NOTIFY)
        self.assertFalse(self.finish(job), 'her calendar is not declared')
        self.declare('asha', 'bina')
        self.assertEqual(self.written(chat), before)
        self.tamper(job, resource_id='bina')
        self.assertFalse(self.finish(job), 'another person')
        self.tamper(job, service_snapshot__resource_id='bina')
        self.assertFalse(self.finish(job), 'another person than the booking')
        self.tamper(job, resource_id='asha', service_snapshot__resource_id='asha')
        self.assertTrue(self.finish(job))

    def test_one_made_too_late_is_taken_out_again(self):
        chat = self.made()
        job = self.take(chat)
        self.assertEqual(self.move(chat, '11:00')['code'], 'rescheduled')
        # The removal ran first and found nothing; then the late answer of the create arrives.
        self.db.sql("UPDATE appointment_system.delivery_jobs SET state='completed' WHERE kind='booking_cancelled' AND booking_id=" + literal(chat['booking']) + ';')
        self.assertTrue(self.finish(job))
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'suppressed'], [REMOVE, 1, 'pending'], [CREATE, 2, 'pending']])
        self.assertEqual(self.meetings(chat), [])
        removal = self.take(chat, REMOVE)
        self.assertEqual(removal['payload']['contact_channel'], 'whatsapp')
        self.assertFalse(self.finish(removal, 'obsolete'), 'a removal is always done')
        self.assertFalse(self.finish(removal, 'waiting'))
        self.assertTrue(self.finish(removal))
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'suppressed'], [REMOVE, 1, 'completed'], [CREATE, 2, 'pending']])

    def test_a_claimed_one_whose_booking_changed_is_let_go(self):
        chat = self.made()
        job = self.take(chat)
        self.assertEqual(self.cancel(chat)['code'], 'cancelled')
        self.assertTrue(self.finish(job, 'obsolete'))
        self.assertEqual(self.copies(chat), [[CREATE, 1, 'suppressed'], [REMOVE, 1, 'pending']])
        self.assertEqual(self.meetings(chat), [])

    def test_one_google_refused_is_shown_in_the_room_and_sent_again_from_there(self):
        call = self.made('phone')
        job = self.take(call)
        self.assertTrue(self.finish(job, 'attention', error='google_calendar_binding_invalid'))
        listed = [item for item in self.staff('studio_site_state')['items'] if item.get('key') == 'delivery:' + job['id']]
        self.assertEqual([(item['kind'], item['channel']) for item in listed], [('booking_message', 'calendar')])
        answer = self.staff('studio_site_retry', str(uuid4()), 'delivery:' + job['id'], listed[0]['revision'], 'Sent again from the room')
        self.assertEqual(answer['code'], 'retry_queued')
        self.assertEqual(self.copies(call), [[CREATE, 1, 'pending']])
        self.assertTrue(self.finish(self.take(call)))
        self.assertFalse([item for item in self.staff('studio_site_state')['items'] if item.get('key') == 'delivery:' + job['id']])

    def test_try_again_works_after_the_last_try_too(self):
        call = self.made('phone')
        job = self.calendar_job(call, CREATE, 1)
        self.db.sql('UPDATE appointment_system.delivery_jobs SET attempts=20 WHERE id=' + literal(job) + ';')
        self.assertIsNone(self.worker.claim_google_delivery('calendar'))
        self.assertEqual(self.copies(call), [[CREATE, 1, 'needs_review']])
        answer = self.staff('studio_site_retry', str(uuid4()), 'delivery:' + job, 0, 'Sent again from the room')
        self.assertEqual(answer['code'], 'retry_queued')
        again = self.worker.claim_google_delivery('calendar')
        self.assertEqual((again['id'], again['attempts']), (job, 1))
        self.assertTrue(self.finish(again))
        self.assertEqual(self.copies(call), [[CREATE, 1, 'completed']])


class Closed(CopiesFixture):
    def test_no_login_reaches_the_new_functions(self):
        for name in NEW:
            signatures = self.db.value(
                "SELECT jsonb_agg(p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace='appointment_system'::regnamespace AND p.proname=" + literal(name) + ';')
            self.assertEqual(len(signatures), 1, name)
            for login in LOGINS + ('public',):
                with self.subTest(function=name, login=login):
                    self.assertEqual(self.db.scalar('SELECT has_function_privilege(' + literal(login) + ',' + literal(signatures[0]) + ",'EXECUTE');"), 'f')

    def test_the_way_goes_with_the_personal_data(self):
        self.saved()
        chat = self.made()
        stripped = self.db.value('SELECT appointment_system.privacy_strip_booking(payload) FROM appointment_system.delivery_jobs WHERE kind=' +
                                 literal(CREATE) + ' AND booking_id=' + literal(chat['booking']) + ';')
        self.assertNotIn('contact_channel', stripped)
        self.assertEqual(stripped['service_snapshot']['meeting'], 'chat')


class OnePersonWebsite(ConvertedFixture):
    """A website that moved from version 1.x: its one provider's calendar is the website's own `calendar`."""

    def copy_of(self, meeting):
        """The copy a booking of provider `default` would get: the calendar, or nothing."""
        return self.db.scalar('SELECT appointment_system.calendar_copy(jsonb_populate_record(NULL::appointment_system.bookings,' +
                              literal({'resource_id': 'default', 'service_snapshot': {'meeting': meeting, 'settings_version': 3}}) + '::jsonb));') or None

    def test_its_chats_and_calls_stand_on_the_website_s_own_calendar(self):
        for combined in (False, True):
            with self.subTest(combined=combined):
                self.db.sql('TRUNCATE appointment_system.google_resources,appointment_system.google_resource_grants CASCADE;')
                self.converted(combined)
                self.assertEqual([self.copy_of(meeting) for meeting in ('chat', 'phone', 'google_meet', 'internal')], ['calendar', 'calendar', None, None])
        self.db.sql('UPDATE appointment_system.google_resources SET grant_id=NULL;')
        self.assertIsNone(self.copy_of('chat'))

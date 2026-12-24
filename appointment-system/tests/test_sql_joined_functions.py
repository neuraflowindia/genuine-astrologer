"""rc.3's shared functions (090) on a real database, all invented: what the public read, the promise and the format 3
checkout say of the new settings, and that a website which sets none of them, or switches them off, says nothing new.
What each part does by itself has its own tests: a chat and an audio call's contact (085), the second notice (086), a
fee per way and online only (087), the cancellation rule and cancelling online (088)."""
from copy import deepcopy

from tools.checks.sql_target import literal
from .settings_v3_cases import FEES, NIGHT, WAYS, base, provider, service
from .sql_settings_v3 import ABSENT, BookingV3Fixture

RULE = {'phone': ['phone_in', 'whatsapp']}
SITE = {'contact_rule', 'email_required', 'notice_bands', 'self_cancel'}


class JoinedFixture(BookingV3Fixture):
    def document_with(self, *, offered=None, person=None, **members):
        document = base() | deepcopy(members)
        document['services'] = [service(**(offered or {}))]
        document['providers'] = [provider(**(person or {}))]
        self.document = document
        self.use(document)
        self.calendar('asha')
        return document

    def read(self):
        self.db.sql('SELECT appointment_system.refresh_public_read();')
        return self.db.value('SELECT appointment_system.public_read_document();')


class Read(JoinedFixture):
    def test_a_website_that_sets_nothing_or_switches_everything_off_says_nothing_new(self):
        self.document_with()
        before, promise = self.read(), self.promise()
        self.document_with(email_required=False, notice_bands=[], self_cancel=False,
                           person={'payment': provider()['payment'] | {'online_only': False},
                                   'timing': {'notice_minutes': None, 'horizon_days': None, 'buffer_after_minutes': None,
                                              'notice_bands': []}})
        after = self.read()
        self.assertTrue(SITE.isdisjoint(after['site']))
        self.assertNotIn('notice_bands', after['providers'][0]['timing'])
        self.assertEqual(self.promise(), promise)
        self.assertEqual(after, before)

    def test_each_member_is_read_only_while_it_says_something(self):
        members = {'contact_rule': RULE, 'email_required': True, 'notice_bands': [NIGHT], 'self_cancel': True}
        self.document_with(lookup='code', **members)
        read = self.read()
        self.assertEqual({name: read['site'].get(name) for name in SITE}, members)
        self.assertEqual(read['providers'][0]['timing'], {'notice_minutes': 120, 'horizon_days': 21, 'notice_bands': [NIGHT]})
        # The master's own rules never reach the read: a person's `online_only`, the cancelled row.
        self.document_with(person={'payment': provider()['payment'] | {'online_only': True}})
        self.assertNotIn('online_only', str(self.read()))

    def test_a_service_s_ways_and_fees(self):
        self.document_with(offered={'meetings': WAYS, 'fees': FEES})
        entry = self.read()['providers'][0]['services'][0]
        self.assertEqual((entry['fees'], entry['pricing']['amount_paise']), (FEES, 60000))
        self.assertEqual(entry['meetings'], [{'kind': way, 'bookable': True} for way in WAYS])
        # Without her calendar the video call alone is closed: a chat needs none.
        self.forget_meet_calendars()
        self.assertEqual([way['bookable'] for way in self.read()['providers'][0]['services'][0]['meetings']], [True, True, False])


class Promise(JoinedFixture):
    def test_the_promise_carries_the_fee_of_every_way_and_the_call_s_rule(self):
        self.document_with(offered={'meetings': WAYS})
        plain, digest = self.promised(), self.promise()
        self.assertTrue({'fees', 'contact_rule'}.isdisjoint(plain))
        self.document_with(offered={'meetings': WAYS, 'fees': FEES}, contact_rule=RULE)
        self.assertEqual(self.promised(), plain | {'fees': FEES, 'contact_rule': RULE})
        self.assertNotEqual(self.promise(), digest)

    def test_a_rule_for_calls_leaves_every_other_promise_as_it_was(self):
        # Only an audio call follows the rule; a chat always means WhatsApp.
        for offered in ({}, {'meetings': ['google_meet']}, {'meetings': ['chat', 'google_meet']}):
            with self.subTest(offered=offered):
                self.document_with(offered=offered)
                before = self.promise()
                self.document_with(offered=offered, contact_rule=RULE, email_required=True, notice_bands=[NIGHT])
                self.assertEqual(self.promise(), before)

    def test_a_fee_or_a_rule_changed_while_the_page_is_open_is_shown_never_charged(self):
        self.document_with(offered={'meetings': WAYS, 'fees': FEES}, contact_rule=RULE)
        for changes in ({'offered': {'meetings': WAYS, 'fees': FEES | {'chat': 150100}}, 'contact_rule': RULE},
                        {'offered': {'meetings': WAYS, 'fees': FEES}, 'contact_rule': {'phone': ['whatsapp']}},
                        {'offered': {'meetings': WAYS}, 'contact_rule': RULE}):
            with self.subTest(changes=changes):
                draft = self.draft(meeting='google_meet')
                self.document_with(**changes)
                before = self.bookings()
                self.assertEqual(self.reserve(draft), {'code': 'promise_changed', 'promise': self.promised(),
                                                       'promise_digest': self.promise()})
                self.assertEqual((self.outcome(draft), self.bookings()), ('rejected', before))
                self.document_with(offered={'meetings': WAYS, 'fees': FEES}, contact_rule=RULE)


class Checkout(JoinedFixture):
    def test_the_compulsory_email(self):
        self.document_with(email_required=True)
        draft = self.draft()
        self.assertEqual(self.reserve(draft), {'code': 'invalid_details', 'fields': ['email']})
        self.assertEqual((self.outcome(draft), self.bookings()), ('rejected', 0))
        self.assertEqual(self.reserve(self.draft(email='visitor@example.com'))['code'], 'reserved')
        # Off, and on a website that never set it, an email stays the visitor's choice.
        for members in ({'email_required': False}, {}):
            with self.subTest(members=members):
                self.document_with(**members)
                self.db.sql('TRUNCATE appointment_system.checkout_contexts CASCADE;')
                self.assertEqual(self.reserve(self.draft())['code'], 'reserved')

    def test_a_missing_email_is_named_also_where_it_would_be_verified(self):
        # Both switches on: the details' own check refuses it too, but without a name, so the compulsory email comes first.
        self.document_with(email_required=True, booking_verification={'email': True, 'sms': False}, required_contacts=['email', 'phone'])
        draft = self.draft()
        self.assertEqual(self.reserve(draft), {'code': 'invalid_details', 'fields': ['email']})
        self.assertEqual((self.outcome(draft), self.bookings()), ('rejected', 0))
        # With one it goes on to the verification, as before.
        self.assertEqual(self.reserve(self.draft(email='visitor@example.com')), {'code': 'verification_required'})
        # What is wrong before the details is still said first.
        self.assertEqual(self.reserve(self.draft(meeting='chat')), {'code': 'invalid_request'})

    def test_a_channel_word_outside_the_two_is_an_invalid_request_and_null_is_none(self):
        self.document_with()
        for value in ('phone_in', 'sms', '', 1, True, ['phone'], {'phone': True}):
            with self.subTest(value=value):
                self.refused_booking(self.draft(contact_channel=value), 'invalid_request')
        answer = self.reserve(self.draft(contact_channel=None))
        self.assertEqual(answer['code'], 'reserved', answer)
        self.assertIsNone(self.booking(answer['booking_id'])['contact_channel'])

    def test_a_channel_is_refused_where_nothing_asks_for_one(self):
        # A video call reaches nobody by phone, and an audio call without a rule is what it was: the provider calls.
        for offered, way in (({}, ABSENT), ({'meetings': ['phone', 'google_meet']}, 'phone'),
                             ({'meetings': ['phone', 'google_meet']}, 'google_meet')):
            for channel in ('whatsapp', 'phone'):
                with self.subTest(way=way, channel=channel):
                    self.document_with(offered=offered)
                    self.refused_booking(self.draft(meeting=way, contact_channel=channel), 'contact_unavailable')

    def test_a_way_the_service_does_not_offer(self):
        self.document_with(offered={'meetings': ['phone', 'google_meet']})
        self.refused_booking(self.draft(meeting='chat'), 'invalid_request')

    def test_a_booking_on_a_website_without_the_new_settings_is_what_it_was(self):
        self.document_with(offered={'meetings': ['phone', 'google_meet']})
        row = self.booking(self.reserve(self.draft(meeting='phone'))['booking_id'])
        self.assertIsNone(row['contact_channel'])
        self.assertEqual((row['amount_paise'], row['service_snapshot']['pricing']['amount_paise']), (60000, 60000))
        self.assertTrue({'fees', 'contact_rule'}.isdisjoint(row['service_snapshot']['promise']))


class Closed(JoinedFixture):
    def test_the_new_functions_are_nobody_s_to_call(self):
        for name in ('notice_bands_valid(jsonb)', 'contact_rule_valid(jsonb)', 'service_fees_valid(jsonb)',
                     'cancelled_refund(uuid)', 'contact_channel_answer(jsonb,text,text,text)',
                     'start_notice(jsonb,timestamp)', 'service_for_way(jsonb,text)',
                     'cancellation_verdict(appointment_system.bookings,text,timestamptz)'):
            for role in ('public', 'abs_company', 'appointment_system_web'):
                with self.subTest(name=name, role=role):
                    if role == 'public' or self.db.scalar('SELECT to_regrole(' + literal(role) + ') IS NOT NULL;') == 't':
                        self.assertEqual(self.db.scalar('SELECT has_function_privilege(' + literal(role) +
                                                        ",'appointment_system." + name + "'::regprocedure,'EXECUTE');"), 'f')

"""Ways and contact (migration 085) on a real database, all invented: how a chat and an audio call reach the customer (the
vectors the browser module runs too), what every message, receipt and staff answer then says of it and that the number
stands nowhere new, a corrected number and the compulsory email, the full-refund line of a cancellation, removal, and that
a booking on a website which sets none of it is told in exactly the words of 084.

The messages are made from the starting words (`tools/format3/default-words.json`), as a new website's pack is, from the
facts the database froze. What the checkout and the public read do with the settings is `test_sql_joined_functions`."""
import base64
import json
from copy import deepcopy
from pathlib import Path
from unittest import mock
from uuid import uuid4

from appointment_system import email_messages, message_pack
from tools.checks.sql_target import literal
from tools.format3 import pack_builder
from . import owed_message_pack
from .migration_checks import functions
from .owed_privacy import Journal, PrivacyFixture
from .schedule_before import MIGRATIONS
from .settings_v3_cases import WAYS, base, service
from .sql_settings_v3 import ABSENT, WEB
from .test_booking_link import link_keys
from .test_default_words import registered, words
from .test_owed_p4_format3_emails import HER, declared
from .test_sql_owed_outbox_events import EventsFixture

SHARED = Path(__file__).parent / 'fixtures' / 'ways-to-talk'
WORDS = json.loads((SHARED / 'pack-words.json').read_text())
RULE = {'phone': ['phone_in', 'whatsapp']}
HOME, OTHER, ABROAD = '+919876543212', '+919876543213', '+12025550123'
EMAIL = 'visitor@example.test'
# way, number, asked for, how she is reached, the name it goes by
REACHED = (('chat', HOME, ABSENT, 'whatsapp', 'chat'), ('chat', ABROAD, 'whatsapp', 'whatsapp', 'chat'),
           ('phone', HOME, ABSENT, 'phone', 'phone'), ('phone', HOME, 'whatsapp', 'whatsapp', 'whatsapp'),
           ('phone', ABROAD, ABSENT, 'whatsapp', 'whatsapp'), ('google_meet', HOME, ABSENT, None, None))


class Vectors(EventsFixture):
    def test_how_a_way_reaches_a_number(self):
        cases = json.loads((SHARED / 'contact-channels.json').read_text())['cases']
        self.assertGreaterEqual(len(cases), 31)
        for case in cases:
            with self.subTest(case['name']):
                asked = 'NULL' if case['asked'] is None else literal(case['asked'])
                rule = 'NULL' if case['rule'] is None else literal(case['rule'])
                number = 'NULL' if case['number'] is None else literal(case['number'])
                self.assertEqual(self.db.value('SELECT appointment_system.contact_channel_answer(' + rule + '::jsonb,' + literal(case['way']) +
                                               ',' + number + ',' + asked + ');'), case['answer'])

    def test_the_lines_a_pack_needs_and_the_states_of_a_message(self):
        for case in WORDS['lines']:
            with self.subTest(case['name']):
                self.assertEqual(self.db.value('SELECT to_jsonb(appointment_system.message_pack_meeting_words(' + literal(case['pack']) +
                                               '::jsonb,' + literal(case['document']) + '::jsonb));'), case['missing'])
        for case in WORDS['states']:
            with self.subTest(case['name']):
                self.assertEqual(self.db.scalar('SELECT appointment_system.message_state(' + literal(case['states']) + '::jsonb,' +
                                                literal(case['facts']) + '::jsonb);'), case['key'])
        lines = self.db.value("SELECT jsonb_object_agg(k,appointment_system.meeting_words_line(k)) FROM unnest(ARRAY['google_meet','phone',"
                              "'in_person','chat','whatsapp','internal']) k;")
        self.assertEqual(lines, message_pack.MEETING_LINES | {'internal': None})

    def test_a_chat_s_terms(self):
        spec = {'location': None}
        terms = {kind: self.db.value('SELECT appointment_system.service_meeting_terms(' + literal(spec) + "::jsonb,'{}'::jsonb," + literal(kind) + ');')
                 for kind in ('chat', 'phone')}
        self.assertEqual(terms, {'chat': {'meeting': 'chat', 'meeting_platform': 'WhatsApp chat', 'location': None},
                                 'phone': {'meeting': 'phone', 'meeting_platform': 'Phone call', 'location': None}})

    def test_a_pack_may_have_the_cancelled_row_and_no_other_new_one(self):
        for grid, kept in (('booking_cancelled', True), ('booking_moved', False)):
            pack = owed_message_pack.build()
            next(kind for kind in pack['kinds'] if kind['id'] == 'cancelled')['grid'] = grid
            pack = owed_message_pack.redigest(pack)
            with self.subTest(grid=grid):
                if kept:
                    self.assertEqual(self.load(pack)['digest'], pack['digest'])
                else:
                    self.failed('SELECT appointment_system.configure_message_pack(' + literal(pack) + "::jsonb,'Synthetic pack');",
                                'invalid message pack')

    def test_a_pack_may_carry_the_look_of_its_emails(self):
        dressed = owed_message_pack.redigest(owed_message_pack.build() | {'look': owed_message_pack.look()})
        self.assertEqual(self.load(dressed)['digest'], dressed['digest'])
        stored = json.loads(self.db.scalar("SELECT pack->'look' FROM appointment_system.message_pack_now();"))
        self.assertEqual(stored, owed_message_pack.look())
        for value in (None, 'brown', []):
            wrong = owed_message_pack.redigest(dressed | {'look': value})
            with self.subTest(look=value):
                self.failed('SELECT appointment_system.configure_message_pack(' + literal(wrong) + "::jsonb,'Synthetic pack');",
                            'invalid message pack')
        # The website's own look goes as it came: the next pack without one brings the usual look back.
        self.load(owed_message_pack.build())
        self.assertIsNone(self.db.scalar("SELECT pack->'look' FROM appointment_system.message_pack_now();") or None)


class WaysFixture(EventsFixture):
    """Asha's one service offers a chat, an audio call and a video call; the messages come from the starting words."""

    def setUp(self):
        super().setUp()
        self.load(registered(pack_builder.build(words(), self.db.scalar("SELECT appointment_system.installation_value('origin');")).pack))
        self.orders = 0
        patcher = mock.patch('appointment_system.email_messages.installation', side_effect=declared)
        patcher.start()
        self.addCleanup(patcher.stop)

    def website(self, *, meetings=WAYS, **members):
        self.document = base() | deepcopy(members)
        self.document['services'] = [service(**({'meetings': list(meetings)} if meetings else {}))]
        self.use(self.document)
        self.calendar('asha')

    def made(self, way=ABSENT, phone=HOME, asked=ABSENT, email=EMAIL, **changes):
        """A paid booking on a day of its own; `payment` is what a correction of it names."""
        self.orders += 1
        payment = 'pay_w' + str(self.orders)
        made = self.paid(start=self.at('10:00', self.local_day(1 + self.orders)), order='order_w' + str(self.orders), payment=payment,
                         meeting=way, phone=phone, contact_channel=asked, email=email, **changes)
        return made | {'payment': payment}

    def of_booking(self, expression, made):
        """`expression` over the booking's row `b`."""
        return self.db.value('SELECT ' + expression + ' FROM appointment_system.bookings b WHERE b.id=' + literal(made['booking']) + ';')

    def receipt(self, made):
        return self.of_booking('appointment_system.booking_receipt_facts(b,clock_timestamp())', made)

    def message(self, job):
        """A queued message as the message lane makes it."""
        pack = message_pack.from_store(self.db.value('SELECT appointment_system.message_pack_at(' + str(job['pack']) + ');'))
        rendered = message_pack.render(pack, {'kind': job['kind'], 'subject': job['subject'], 'recipient': job['recipient'], 'channel': job['channel'],
                                              'language': job['language'], 'template_keys': job['keys'], 'snapshot': job['snapshot'],
                                              'state': job['state_key'], 'pack_revision': job['pack'],
                                              'values': {'linkKey': link_keys().token(job['booking'], job['snapshot']['booking']['link_epoch'])}})
        return json.dumps(rendered, ensure_ascii=False)

    def email(self, made, role='customer', kind='booking_ack', revision=1):
        """The email the delivery lane would send: (the frozen payload, the text, the calendar file or None)."""
        payload = self.db.value('SELECT appointment_system.message_email_payload(' + literal(made['booking']) + ',' + str(revision) + ',' + literal(kind) +
                                ',' + literal('customer' if role == 'customer' else 'client') + ",'{}'::jsonb,'');")
        pack = message_pack.from_store(self.db.value('SELECT appointment_system.message_pack_at(' + str(payload['pack_revision']) + ');'))
        sent = email_messages.render_format3_message({'id': str(uuid4()), 'kind': kind, 'recipient_role': role, 'payload': payload,
                                                      'destination': EMAIL if role == 'customer' else HER}, pack, link_keys())
        files = [base64.b64decode(item['content']).decode() for item in sent.get('attachments', ())]
        return payload, sent['text'], files[0].replace('\r\n ', '') if files else None

    def correct(self, made, phone, *, email=EMAIL, revision=1, operation=None):
        return self.staff('studio_support_change', operation or str(uuid4()), made['draft']['request'], revision, 'contact_correction',
                          'Synthetic correction', made['payment'], email, phone)


class Told(WaysFixture):
    def test_each_way_is_told_by_name_and_the_number_only_where_it_was(self):
        self.website(contact_rule=RULE)
        for way, phone, asked, channel, name in REACHED:
            with self.subTest(way=way, phone=phone, asked=asked):
                made = self.made(way, phone, asked, language='en')
                self.assertEqual(self.booking(made['booking'])['contact_channel'], channel)
                known = {} if channel is None else {'contact_channel': channel}
                digits = phone[-10:]

                receipt = self.receipt(made)
                self.assertEqual({key: receipt[key] for key in receipt if key == 'contact_channel'}, known)
                self.assertEqual(receipt['meeting_state'], 'preparing' if way == 'google_meet' else 'not_created')
                self.assertNotIn(digits, json.dumps(receipt))
                detail = self.detail(made)
                item = self.db.value('SELECT appointment_system.plug_calendar_item(' + literal(made['claim']) + ');')
                for answer in (detail, item):
                    self.assertEqual({key: answer[key] for key in answer if key == 'contact_channel'}, known)

                jobs = self.of(made['booking'])
                self.assertEqual({(job['kind'], job['recipient'], job['channel']) for job in jobs},
                                 {('booking', 'visitor', 'whatsapp'), ('booking', 'visitor', 'sms'), ('bookingTeacher', 'her', 'whatsapp'),
                                  ('bookingTeacher', 'her', 'sms')})
                for job in jobs:
                    self.assertEqual(job['snapshot']['booking'].get('contact_channel'), channel)
                    self.assertEqual('contact_channel' in job['snapshot']['booking'], channel is not None)
                if way == 'google_meet':
                    continue
                self.assertEqual({job['state'] for job in jobs}, {'pending'}, 'nothing waits for a link')
                named = {language: ways[name] for language, ways in WORDS['names'].items()}
                for job in jobs:
                    text = self.message(job)
                    if job['channel'] == 'whatsapp':
                        self.assertIn(named[job['language']], text)
                    if job['recipient'] == 'visitor':
                        self.assertNotIn(digits, text.replace(' ', ''))
                payload, text, file = self.email(made)
                self.assertIn(named['en'], text)
                self.assertIn('LOCATION:' + named['en'], file)
                self.assertNotIn(digits, file.replace(' ', ''))
                self.assertNotIn(digits, text.replace(' ', ''))
                self.assertEqual(payload['booking'].get('contact_channel'), channel)
                _, text, file = self.email(made, 'resource')
                self.assertIn(named['hi'], text)
                self.assertIn(digits, text.replace(' ', ''), 'she calls or writes to this number')

    def test_a_call_without_a_rule_is_told_as_it_was(self):
        self.website()
        made = self.made('phone', language='en')
        self.assertIsNone(self.booking(made['booking'])['contact_channel'])
        for answer in (self.receipt(made), self.detail(made), self.of(made['booking']), self.email(made)[0],
                       self.db.value('SELECT appointment_system.plug_calendar_item(' + literal(made['claim']) + ');')):
            self.assertNotIn('contact_channel', json.dumps(answer))
        _, text, file = self.email(made)
        self.assertIn('Phone call', text)
        self.assertNotIn('LOCATION', file)

    def test_only_a_full_refund_owed_is_promised_and_only_to_the_customer(self):
        self.website(contact_rule=RULE)
        made = self.made('chat', language='en')
        answer = self.staff('studio_appointment_cancel', str(uuid4()), made['claim'], 1, 'Synthetic cancellation')
        self.assertEqual(answer['code'], 'cancelled', answer)
        for facts, owed in (({'verdict': 'refund', 'refund_paise': 60000, 'email': True}, True), ({'verdict': 'refund', 'refund_paise': 0, 'email': True}, False),
                            ({'verdict': 'no_refund', 'refund_paise': 0, 'email': True}, False), ({'verdict': 'none', 'refund_paise': 60000, 'email': True}, False),
                            (None, False)):
            with self.subTest(facts=facts):
                self.db.sql('SET session_replication_role=replica;UPDATE appointment_system.staff_appointment_actions SET cancel_facts=' +
                            (literal(facts) + '::jsonb' if facts else 'NULL') + " WHERE action='cancel' AND booking_id=" + literal(made['booking']) + ';')
                payload, text, _ = self.email(made, kind='booking_cancelled', revision=2)
                self.assertEqual('fullrefund' in payload['state'].split('+'), owed)
                self.assertEqual('You will get a full refund.' in text, owed)
                self.assertNotIn('refunded', text)
                payload, text, _ = self.email(made, 'resource', kind='booking_cancelled', revision=2)
                self.assertNotIn('fullrefund', payload['state'])


class Corrected(WaysFixture):
    def written(self, made):
        return self.db.value("SELECT jsonb_build_array(b.phone,b.email,b.revision,b.contact_channel,b.link_epoch,(SELECT count(*) FROM "
                             'appointment_system.receipt_recoveries WHERE request_id=b.request_id),(SELECT count(*) FROM appointment_system.message_jobs '
                             'WHERE booking_id=b.id),(SELECT count(*) FROM appointment_system.delivery_jobs WHERE booking_id=b.id)) '
                             'FROM appointment_system.bookings b WHERE b.id=' + literal(made['booking']) + ';')

    def test_a_new_number_keeps_the_way_it_can_be_reached_else_takes_the_rule_s_own(self):
        self.website(contact_rule=RULE)
        for way, asked, phone, expected in (('phone', ABSENT, ABROAD, 'whatsapp'), ('phone', ABSENT, OTHER, 'phone'), ('phone', 'whatsapp', OTHER, 'whatsapp'),
                                            ('chat', ABSENT, ABROAD, 'whatsapp'), ('google_meet', ABSENT, ABROAD, None)):
            with self.subTest(way=way, asked=asked, phone=phone):
                made = self.made(way, HOME, asked)
                operation = str(uuid4())
                answer = self.correct(made, phone, operation=operation)
                self.assertEqual((answer['code'], answer['revision']), ('contact_corrected', 2), answer)
                row = self.booking(made['booking'])
                self.assertEqual((row['phone'], row['contact_channel']), (phone, expected))
                self.assertEqual({job['snapshot']['booking'].get('contact_channel') for job in self.of(made['booking']) if job['revision'] == 2}, {expected})
                # The same request again answers the same and changes nothing.
                before = self.written(made)
                self.assertEqual(self.correct(made, phone, operation=operation), answer)
                self.assertEqual(self.written(made), before)

    def test_the_rule_the_booking_was_made_under_decides(self):
        self.website(contact_rule={'phone': ['phone_in']})
        made = self.made('phone')
        self.website(contact_rule=RULE)
        before = self.written(made)
        # Today's rule would allow WhatsApp; hers never did, so a number abroad cannot be reached.
        self.assertEqual(self.correct(made, ABROAD), {'code': 'contact_unavailable'})
        self.assertEqual(self.written(made), before)
        # A changed address alone asks nothing of the number, and another number at home is fine.
        self.assertEqual(self.correct(made, HOME, email='other@example.test')['code'], 'contact_corrected')
        self.assertEqual(self.correct(made, OTHER, revision=2)['code'], 'contact_corrected')
        self.assertEqual(self.booking(made['booking'])['contact_channel'], 'phone')

    def test_a_booking_that_names_no_channel_keeps_none(self):
        self.website()
        made = self.made('phone')
        self.website(contact_rule={'phone': ['phone_in']})
        self.assertEqual(self.correct(made, ABROAD)['code'], 'contact_corrected')
        self.assertIsNone(self.booking(made['booking'])['contact_channel'])

    def test_the_compulsory_email_stays_in_a_correction(self):
        self.website(contact_rule=RULE)
        made, without = self.made('phone'), self.made('phone', email=ABSENT)
        self.website(contact_rule=RULE, email_required=True)
        before = self.written(made)
        self.assertEqual(self.correct(made, OTHER, email=None), {'code': 'invalid_details'})
        self.assertEqual(self.written(made), before)
        self.assertEqual(self.correct(made, OTHER, email='other@example.test')['code'], 'contact_corrected')
        # A booking made before the rule without an address: its number can still be put right.
        self.assertEqual(self.correct(without, OTHER, email=None)['code'], 'contact_corrected')
        # Switched off again, an address may go, as before.
        self.website(contact_rule=RULE, email_required=False)
        self.assertEqual(self.correct(made, OTHER, email=None, revision=2)['code'], 'contact_corrected')
        self.assertIsNone(self.booking(made['booking'])['email'])


class Removed(Journal, WaysFixture):
    def test_how_she_was_reached_goes_with_the_personal_data(self):
        self.website(contact_rule=RULE)
        made = self.made('phone', HOME, 'whatsapp')
        self.assertEqual(self.correct(made, ABROAD)['code'], 'contact_corrected')
        self.assertIn('message_jobs', self.hits('"contact_channel": "'))
        PrivacyFixture.age(self, made['booking'], 400)
        PrivacyFixture.settle(self, made['booking'])
        self.approve('consultation-record-v1')
        self.erase(made['booking'])
        row = self.booking(made['booking'])
        self.assertEqual((row['personal_erased_at'] is not None, row['phone'], row['contact_channel']), (True, '', None))
        self.assertEqual(self.hits('"contact_channel": "'), {})
        # The erased booking is still read: a chat or a call without a channel.
        self.assertNotIn('contact_channel', self.receipt(made))

    def test_a_saved_payload_loses_it_at_the_top_and_inside_the_booking(self):
        payload = {'contact_channel': 'whatsapp', 'service': 'kept', 'booking': {'contact_channel': 'phone', 'starts_at': 'kept'}}
        for given, left in ((payload, {'service': 'kept', 'booking': {'starts_at': 'kept'}}), ({'contact_channel': 'phone', 'kept': 1}, {'kept': 1})):
            self.assertEqual(self.db.value('SELECT appointment_system.privacy_strip_booking(' + literal(given) + '::jsonb);'), left)


# What 085 re-made, as each stood before it (its last definition in 001-084), in a schema of its own.
BEFORE = ('meeting_words_line', 'service_meeting_terms', 'message_pack_meeting_words', 'message_booking_facts', 'message_booking_snapshot', 'message_state',
          'message_email_payload', 'booking_receipt_facts', 'staff_booking_facts', 'plug_calendar_item', 'privacy_strip_booking')
SCHEMA = 'ways_before_085'
ROW = "(SELECT b FROM appointment_system.bookings b WHERE b.id=(c->>'booking')::uuid)"
AT = "'2031-01-01T00:00:00Z'::timestamptz"


class Unchanged(WaysFixture):
    """A website without the new settings: every answer is 084's, byte for byte."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        made = {}
        for path in sorted(MIGRATIONS.glob('[0-9][0-9][0-9]_*.sql')):
            if path.name < '085':
                made |= {name: found[-1] for name, found in functions(path.read_text()).items() if name in BEFORE}
        text = ';'.join(made[name] for name in BEFORE) + ';'
        for name in BEFORE:
            text = text.replace('appointment_system.' + name + '(', SCHEMA + '.' + name + '(')
        cls.db.sql('DROP SCHEMA IF EXISTS ' + SCHEMA + ' CASCADE;CREATE SCHEMA ' + SCHEMA + ';SET check_function_bodies=off;' + text)
        cls.addClassCleanup(cls.db.sql, 'DROP SCHEMA IF EXISTS ' + SCHEMA + ' CASCADE;')

    def same(self, question, cases):
        """`question` is SQL with AT for the schema, over each of `cases` (`c`): both answers' exact text."""
        text = '(' + question + ')::text'
        for case in cases:
            now, before = self.db.value('SELECT jsonb_build_array(' + text.replace('AT.', 'appointment_system.') + ',' + text.replace('AT.', SCHEMA + '.') +
                                        ') FROM (SELECT ' + literal(case) + '::jsonb AS c) x;')
            self.assertEqual(now, before, (question, case))
        return now

    def test_every_answer_about_a_booking(self):
        self.website(meetings=('phone', 'google_meet'))
        cases = [self.made('phone'), self.made('google_meet', email=ABSENT), self.made('phone', ABROAD, booking_for='other', declaration=True)]
        self.meeting(cases[1]['booking'])
        self.website(meetings=None)
        cases.append(self.made())
        self.assertEqual(self.staff('studio_appointment_cancel', str(uuid4()), cases[0]['claim'], 1, 'Synthetic cancellation')['code'], 'cancelled')
        contact = "appointment_system.message_her_contact('asha')"
        for question in ('AT.booking_receipt_facts(' + ROW + ',' + AT + ')', "AT.staff_booking_facts(" + ROW + ",'{}'::jsonb," + AT + ')',
                         "AT.staff_booking_facts(" + ROW + ',\'{"kind":"provider"}\'::jsonb,' + AT + ')', "AT.plug_calendar_item((c->>'claim')::uuid)",
                         'AT.message_booking_facts(' + ROW + ',' + contact + ')',
                         "AT.message_booking_snapshot((c->>'booking')::uuid," + contact + ",NULL,NULL,true)",
                         "AT.message_booking_snapshot((c->>'booking')::uuid," + contact + ",'{}'::jsonb,'rescheduled',false)"):
            self.assertTrue(self.same(question, cases))
        for kind in ('booking_ack', 'booking_cancelled', 'payment_review', 'booking_reminder'):
            for role in ('customer', 'client'):
                with self.subTest(kind=kind, role=role):
                    self.assertTrue(self.same("AT.message_email_payload((c->>'booking')::uuid,2," + literal(kind) + ',' + literal(role) + ",'{}'::jsonb,'')", cases))

    def test_every_state_line_and_term(self):
        old = [['pay', 'other', 'birth'], ['meeting', 'booker', 'minor', 'pay'], ['form'], ['email', 'q', 'topics', 'note', 'course', 'wa', 'pair', 'ask'], []]
        facts = [{}, {'pay': 'direct', 'other': True, 'meeting': 'phone', 'birth': True}, {'meeting': 'google_meet', 'booker': True, 'minor': True},
                 {'meeting': 'in_person', 'wa': True, 'q': True, 'course': True}, {'form': 'refused', 'refund': True, 'channel': 'whatsapp'}]
        self.same("AT.message_state(c->'states',c->'facts')", [{'states': states, 'facts': item} for states in old for item in facts])
        kinds = ('google_meet', 'phone', 'in_person', 'internal')
        self.same("coalesce(AT.meeting_words_line(c->>'kind'),'none')", [{'kind': kind} for kind in kinds])
        place = {'name': 'Garden Clinic', 'address': '12 Lake Road', 'maps_url': 'https://maps.example.test/x'}
        self.same("AT.service_meeting_terms(c->'spec',c->'service',c->>'kind')",
                  [{'spec': {'location': place}, 'service': item, 'kind': kind} for kind in kinds for item in ({}, {'location': place | {'name': 'Second room'}})])
        lacking = owed_message_pack.build()
        del lacking['formats']['hi']['forms']['meetingPhone']
        whole = owed_message_pack.build()
        self.same("coalesce(AT.message_pack_meeting_words(c->'pack',c->'spec'),'none')",
                  [{'pack': {'languages': pack['languages'], 'formats': pack['formats']}, 'spec': {'services': [{'meetings': meetings}]}} for pack in (whole, lacking)
                   for meetings in (['phone', 'google_meet'], ['in_person'])])
        self.same("AT.privacy_strip_booking(c)", [{'full_name': 'A', 'kept': 1}, {'phone': '1', 'booking': {'email': 'x', 'kept': 2}, 'kept': 3}, {}])


class LookedUp(WaysFixture):
    def test_my_booking_names_the_way_and_no_number(self):
        self.website(contact_rule=RULE)
        made = self.made('phone', HOME, 'whatsapp', full_name='Meera Rao')
        answer = self.db.value('SELECT appointment_system.api_booking_link(' + literal(made['booking']) + '::uuid,' + literal(
            self.db.scalar('SELECT activation_epoch::text FROM appointment_system.control_product_state;')) + '::uuid);', role=WEB)
        self.assertEqual(answer['code'], 'ok', answer)
        self.assertIn('"contact_channel": "whatsapp"', json.dumps(answer))
        self.assertNotIn(HOME[-10:], json.dumps(answer))

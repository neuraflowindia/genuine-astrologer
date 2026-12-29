"""rc.3, lane W: a chat, an audio call and how the customer is reached, in the engine's own code. No database.

The words the page, the calendar file and the pack share (`fixtures/ways-to-talk/pack-words.json`, which the SQL
twins in `test_sql_ways_contact.py` run too), the states of `meeting`, `call` and `refund` read back from an index key,
the pack lines a website's ways ask for, a value's alternative lengths, the calendar file's place and words (never the
customer's number), the receipt's `contact_channel`, the states the builder makes, and the answers of a refused
contact correction.
"""
import base64
import json
from pathlib import Path
import re
import unittest

from appointment_system import calendar_file, message_pack as mp, plug_routes
from appointment_system.appointment_facts import contact_facts
from tools.format3 import pack_builder as pb
from . import owed_facts as of, owed_message_pack as packs, test_cover_receipt_view as receipts

ROOT = Path(__file__).resolve().parents[1]
SHARED = json.loads((ROOT / 'tests/fixtures/ways-to-talk/pack-words.json').read_text('utf-8'))
WORDS = pb.read_words((ROOT / 'tools/format3/default-words.json').read_bytes())
LINES = {'chat': 'meetingChat', 'whatsapp': 'meetingWhatsapp', 'phone': 'meetingPhone'}
CUSTOMER = '9876543212'  # the last ten digits of the customer's number in `owed_facts`


def kind(states):
    return mp.Kind('made', 'visitor', ('email',), 'booking_new', tuple(states))


def asked(facts):
    """The renderer's booleans for the facts SQL's `message_state` reads."""
    return {'pay': facts.get('pay'), 'other': facts.get('other'), 'meeting': facts.get('meeting'),
            'call': facts.get('meeting') == 'phone' and facts.get('channel') == 'whatsapp',
            'refund': facts.get('refund') is True}


class SharedWords(unittest.TestCase):
    def test_a_way_has_one_name_in_the_calendar_file_and_the_starting_words(self):
        for language, names in SHARED['names'].items():
            for way, name in names.items():
                self.assertEqual(mp.CALENDAR_WAYS[way][language], name)
                self.assertEqual(WORDS['formats'][language]['forms'][LINES[way]], name)
        self.assertEqual({way: set(said) for way, said in mp.CALENDAR_WAYS.items()},
                         {way: set(mp.LANGUAGES) for way in LINES})

    def test_the_lines_a_website_s_ways_ask_for(self):
        for case in SHARED['lines']:
            with self.subTest(case['name']):
                self.assertEqual(mp.meeting_words_missing(case['pack'], case['document']), case['missing'])

    def test_a_strange_rule_or_kind_asks_for_nothing(self):
        pack = {'languages': ['en'], 'formats': {'en': {'forms': {'meetingPhone': 'Phone call'}}}}
        services = [{'id': 's1', 'meetings': ['phone', 'pigeon', 4]}]
        for rule in (None, [], 'whatsapp', {}, {'phone': 'whatsapp'}, {'phone': None}, {'chat': ['whatsapp']}):
            with self.subTest(rule=rule):
                self.assertIsNone(mp.meeting_words_missing(pack, {'services': services, 'contact_rule': rule}))

    def test_every_state_is_written_and_read_back(self):
        for case in SHARED['states']:
            with self.subTest(case['name']):
                made, state = kind(case['states']), asked(case['facts'])
                self.assertEqual(mp.state_key(made, state), case['key'])
                self.assertEqual(mp.state_from_key(made, case['key']),
                                 {name: bool(state[name]) if name == 'other' else state[name] for name in case['states']})

    def test_a_state_of_a_key_the_kind_does_not_list_is_refused(self):
        for states, key in ((('meeting',), 'phone+wacall'), (('call',), 'fullrefund'), (('meeting',), 'chat+phone')):
            with self.subTest(key=key), self.assertRaises(mp.PackInvalid):
                mp.state_from_key(kind(states), key)


class Lengths(unittest.TestCase):
    def test_the_shortest_length_whose_state_holds_counts(self):
        value = mp.Var('meeting', 60, None, (('phone', 30), ('phone,wacall', 12), ('chat', 14)))
        for state, length in (({'meeting': 'phone'}, 30), ({'meeting': 'phone', 'call': True}, 12),
                              ({'meeting': 'chat'}, 14), ({'meeting': 'google_meet'}, 60)):
            with self.subTest(state=state):
                self.assertEqual(value.length(state), length)
        self.assertEqual(mp.Var('name', 40, None, ()).length({'meeting': 'chat'}), 40)

    def test_a_pack_gives_a_value_at_most_four(self):
        for alt, taken in (({'online': 3, 'direct': 4, 'self': 5, 'other': 6}, True),
                           ({'online': 3, 'direct': 4, 'self': 5, 'other': 6, 'birth': 7}, False)):
            pack = packs.build()
            pack['vars'][0]['alt'] = alt
            with self.subTest(count=len(alt)):
                if taken:
                    self.assertEqual(len(next(iter(mp.parse(packs.redigest(pack)).vars.values())).alt), 4)
                else:
                    with self.assertRaises(mp.PackInvalid):
                        mp.parse(packs.redigest(pack))


class CalendarFile(unittest.TestCase):
    """The visitor's file names the way as its place, in fixed words; her number is in no line of it."""

    @classmethod
    def setUpClass(cls):
        cls.starting = mp.parse(pb.build(WORDS, 'https://clinic.example.com').pack)

    def lines(self, language, meeting, channel, pack=None, state='online'):
        booking = of.booking(service_snapshot=dict(of.booking()['service_snapshot'], meeting=meeting))
        if channel:
            booking['contact_channel'] = channel
        made = mp.render(pack or mp.parse(packs.build()),
                         of.job('booking', 'email', language, state, snapshot=of.facts(booking=booking),
                                values={'linkKey': 'l1.k1.QmFzZQ.mac0001'}))
        data, = [base64.b64decode(item['content_b64']) for item in made['attachments']]
        # Without the time of making: two files made one after the other may stand on both sides of a second.
        return [name + ':' + value for name, value in calendar_file.parse(data) if name != 'DTSTAMP']

    def place(self, *arguments):
        return [line for line in self.lines(*arguments) if line.startswith('LOCATION')]

    def test_the_place_is_the_way_in_the_customer_s_language(self):
        for language, names in SHARED['names'].items():
            for meeting, channel, way in (('chat', 'whatsapp', 'chat'), ('phone', 'whatsapp', 'whatsapp'),
                                          ('phone', 'phone', 'phone')):
                with self.subTest(language=language, way=way):
                    got = self.lines(language, meeting, channel, self.starting, meeting + '+self')
                    self.assertEqual([line for line in got if line.startswith('LOCATION')], ['LOCATION:' + names[way]])
                    self.assertNotIn(CUSTOMER, re.sub('[^0-9]', '', ''.join(got)))

    def test_a_booking_without_a_way_of_reaching_keeps_its_file(self):
        for meeting in ('phone', 'google_meet', 'internal'):
            with self.subTest(meeting=meeting):
                self.assertEqual(self.place('en', meeting, None), [])
        self.assertEqual(self.lines('en', 'phone', None), self.lines('en', 'google_meet', None))

    def test_a_pack_may_word_the_file_for_a_chat_and_a_call_on_whatsapp(self):
        pack = packs.build()
        for state in ('chat', 'wacall'):
            made = []
            for old in pack['index']['cal|calendar|en|-']:
                item = pack['templates'][old]
                key, item = packs.template('cal', 'calendar', item['part'], 'en', item['text'] + ' ' + state)
                pack['templates'][key] = item
                made.append(key)
            pack['index']['cal|calendar|en|' + state] = made
        pack = mp.parse(packs.redigest(pack))
        for meeting, channel, state in (('chat', 'whatsapp', 'chat'), ('phone', 'whatsapp', 'wacall')):
            self.assertEqual(mp.calendar_key(pack, 'en', meeting, channel), 'cal|calendar|en|' + state)
            self.assertTrue([line for line in self.lines('en', meeting, channel, pack)
                             if line.startswith('SUMMARY') and line.endswith(' ' + state)])
        for meeting, channel in (('phone', 'phone'), ('phone', None), ('google_meet', None), (None, None)):
            self.assertEqual(mp.calendar_key(pack, 'en', meeting, channel), 'cal|calendar|en|-')
        self.assertEqual(mp.calendar_key(pack, 'hi', 'chat', 'whatsapp'), 'cal|calendar|hi|-')

    def test_an_unknown_state_of_the_file_is_refused(self):
        for state in ('whatsapp', 'call', 'fullrefund', 'online'):
            pack = packs.build()
            pack['index']['cal|calendar|en|' + state] = pack['index']['cal|calendar|en|-']
            with self.subTest(state=state), self.assertRaises(mp.PackInvalid):
                mp.parse(packs.redigest(pack))


class Receipt(unittest.TestCase):
    def setUp(self):
        rows = receipts.Facts()
        rows.setUp()
        self.facts = rows.facts

    def test_a_chat_and_an_audio_call_say_how_the_customer_is_reached(self):
        for meeting, channel in (('chat', 'whatsapp'), ('phone', 'whatsapp'), ('phone', 'phone')):
            with self.subTest(meeting=meeting, channel=channel):
                got = self.facts(meeting_mode=meeting, contact_channel=channel, meeting_state='not_required', meet_url=None)
                self.assertEqual((got['meeting_mode'], got['contact_channel']), (meeting, channel))
        got = self.facts(meeting_mode='phone', meeting_state='not_required', meet_url=None)
        self.assertNotIn('contact_channel', got)

    def test_a_channel_on_another_way_or_an_unknown_one_is_refused(self):
        for meeting, channel in (('google_meet', 'whatsapp'), ('internal', 'whatsapp'),
                                 ('chat', 'phone'), ('phone', 'phone_in'), ('phone', None), ('chat', '')):
            with self.subTest(meeting=meeting, channel=channel), self.assertRaisesRegex(ValueError, 'contact channel'):
                self.facts(meeting_mode=meeting, contact_channel=channel)
        for row in ({}, {'meeting_mode': 'in_person'}):
            with self.subTest(row=row), self.assertRaisesRegex(ValueError, 'contact channel'):
                contact_facts(row | {'contact_channel': 'whatsapp'})
        self.assertEqual(contact_facts({'meeting_mode': 'chat'}), {})


class BuilderStates(unittest.TestCase):
    def test_a_chat_is_made_only_where_the_words_name_it(self):
        self.assertEqual([state['meeting'] for state in pb.states_of(['meeting'])],
                         ['google_meet', 'phone', 'in_person', None])
        self.assertEqual([state['meeting'] for state in pb.states_of(['meeting'], True)],
                         ['google_meet', 'phone', 'in_person', None, 'chat'])

    def test_a_whatsapp_call_stands_only_beside_a_call(self):
        got = pb.states_of(['meeting', 'call'], True)
        self.assertEqual([state['meeting'] for state in got if state['call']], ['phone'])
        self.assertEqual(len(got), 6)
        self.assertEqual(pb.states_of(['call', 'refund']),
                         [{'call': True, 'refund': True}, {'call': True, 'refund': False},
                          {'call': False, 'refund': True}, {'call': False, 'refund': False}])

    def test_words_without_a_chat_line_make_the_pack_they_made(self):
        words = pb.read_words((ROOT / 'tools/format3/default-words.json').read_bytes())
        for language in words['languages']:
            del words['formats'][language]['forms']['meetingChat']
        self.assertFalse([key for key in pb.build(words, 'https://clinic.example.com').pack['index'] if 'chat' in key])


class CorrectionAnswers(unittest.TestCase):
    def test_a_missing_email_and_an_unreachable_number_are_the_staff_s_to_put_right(self):
        for code in ('invalid_details', 'contact_unavailable'):
            self.assertEqual(plug_routes.engine_answer({'code': code, 'detail': 'never passed on'}, frozenset({'contact_corrected'})),
                             (422, {'code': code}))


if __name__ == '__main__':
    unittest.main()

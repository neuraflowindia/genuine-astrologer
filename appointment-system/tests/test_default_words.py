"""Chunk 04, B2 (lane W): the finished default words (`tools/format3/default-words.json`) make a whole pack.

Every kind, channel, language and state is in the pack; the pack parses, keeps within its limits and 1 MiB, and is
byte-identical on a re-run; every message renders from complete facts in every state (no gap left without a value);
the words carry no unfinished wording and no name; the registration files hold one submission per WhatsApp body
(Hinglish as Meta's Hindi) and one row per SMS body, and a filled approved-ids sheet registers them.
"""
from copy import deepcopy
import csv
import io
import json
import os
from pathlib import Path
import re
import unittest

from appointment_system import message_pack as mp
from tools import messages as tool
from tools.checks.public_names import load_names
from tools.format3 import pack_builder as pb
from . import owed_facts as of

WORDS = Path(__file__).resolve().parents[1] / 'tools' / 'format3' / 'default-words.json'
SITE = 'https://clinic.example.com'
KINDS = ('booking', 'moved', 'reminder', 'cancelled', 'bookingTeacher', 'movedTeacher', 'cancelledTeacher',
         'paymentReview', 'enqTeacher', 'enqAck', 'code', 'lookupCode', 'teamNotice')
UNFINISHED = re.compile(r'\b(test|tests|testing|sample|samples|demo|placeholder|dummy|lorem|ipsum|todo|to do|tbd|'
                        r'temporary|draft|beta|mock|example|coming soon|work in progress|not final|internal only)\b',
                        re.IGNORECASE)
# The team's and its clients' names are never written in this package (RD-73): these generic words always, and the
# team's private names list too whenever BOOKING_NAMES_FILE names it (the seal's search reads every file of the package
# with that list, `tools/checks/public_names.py`).
GENERIC_NAMES = re.compile(r'neura|jyotish|haveli|anthropic|vercel|factory|न्यूरा|ज्योतिष', re.IGNORECASE)


def names():
    private = os.environ.get('BOOKING_NAMES_FILE')
    return [GENERIC_NAMES, *(load_names(private) if private else ())]


def words():
    return pb.read_words(WORDS.read_bytes())


def strings(value, skip=()):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            if key not in skip:
                yield from strings(item, skip)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item, skip)


def registered(pack):
    """Every WhatsApp and SMS body registered for its current wording (as `ids` records them)."""
    pack = deepcopy(pack)
    for key, item in pack['templates'].items():
        if item['part'] == 'body' and item['channel'] == 'whatsapp':
            pack['registered'][key] = {'whatsapp': {'name': pb._meta_name(key), 'language': pb.META_LANGUAGE[item['language']],
                                                    'digest': item['submit_digest']}, 'sms': None}
        elif item['channel'] == 'sms':
            pack['registered'][key] = {'whatsapp': None, 'sms': {'flow_id': 'F' + key[-10:], 'digest': item['submit_digest']}}
    return pb.finished(pack)


def booking_facts(state, kind_id):
    service = dict(of.booking()['service_snapshot'], meeting=state.get('meeting') or 'internal')
    if service['meeting'] == 'in_person':
        service['location'] = {'name': 'Garden Clinic', 'address': '12 Lake Road, Sector 4', 'maps_url': 'https://maps.app/x1'}
    booking = of.booking(service_snapshot=service, meet_url=of.MEET, booking_for='self',
                         preparation={'notes': '', 'birth_date': None})
    if state.get('other') or state.get('booker') or state.get('minor'):
        booking['booking_for'] = 'other'
    if state.get('booker'):
        booking.update(booker_name='Ravi Verma', relation='parent')
    if state.get('minor'):
        booking.update(guardian_at='2026-12-15T04:10:00+00:00', age_years=9)
    if state.get('q'):
        booking['preparation']['notes'] = 'Pain in the left knee for a week'
    if state.get('birth'):
        booking['preparation'].update(birth_date='1990-04-12', birth_time='06:30', birth_place='Pune')
    facts = of.facts(booking=booking)
    if kind_id in ('moved', 'movedTeacher'):
        facts['previous'] = {'starts_at': of.EARLIER, 'ends_at': of.EARLIER_END}
    if kind_id == 'paymentReview':
        facts['review'] = {'payment_id': 'pay_A1b2C3', 'reason': 'late'}
    return facts


def interest_facts(state):
    facts = of.interest_facts()
    interest = facts['interest']
    if not state.get('course'):
        facts['course'], interest['offer_id'] = None, None
    if not state.get('email'):
        interest['email'] = None
    if not state.get('topics'):
        interest['topics'] = []
    if not state.get('note'):
        interest['note'] = ''
    return facts


TEAM = {'refused': {'notice': 'account', 'provider': {'id': 'asha', 'names': {'en': 'Asha ji'}}, 'at': of.START},
        'nokeys': {'notice': 'account', 'provider': None, 'at': of.START},
        'mismatch': {'notice': 'account', 'provider': {'id': 'asha', 'names': {'en': 'Asha ji'}}, 'at': of.START},
        'meetwait': {'notice': 'meet_waiting', 'booking_number': of.NUMBER, 'starts_at': of.START,
                     'service_names': {'en': 'First consultation'}},
        'daylimit': {'notice': 'daily_limit', 'limit': 300}}


def job_for(kind, channel, language, key, state):
    if kind.id in ('code', 'lookupCode'):
        return of.job(kind.id, channel, language, key, subject='code', snapshot={}, values={'code': '482913'})
    if kind.id in ('enqTeacher', 'enqAck'):
        return of.job(kind.id, channel, language, key, subject='interest', snapshot=interest_facts(state))
    if kind.id == 'teamNotice':
        return of.job(kind.id, channel, language, key, subject='team', snapshot=TEAM[state['form']])
    return of.job(kind.id, channel, language, key, snapshot=booking_facts(state, kind.id),
                  values={'linkKey': 'l1.k1.QmFzZQ.mac0001'})


class DefaultWords(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.words = words()
        cls.built = pb.build(cls.words, SITE)
        cls.pack = cls.built.pack

    def test_the_pack_parses_within_its_size_and_limits(self):
        parsed = mp.parse(self.pack)
        self.assertEqual(parsed.languages, ('en', 'hi', 'hi-Latn'))
        self.assertLessEqual(len(mp.canonical(self.pack)), mp.MAX_PACK)
        self.assertEqual(pb.limit_problems(self.pack), [])
        self.assertEqual(self.built.files['message-pack.json'], mp.canonical(self.pack) + b'\n')
        self.assertEqual(tool.checked(tool.read_pack(self._write('message-pack.json'))).digest, self.pack['digest'])

    def _write(self, name):
        import tempfile
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / name
        path.write_bytes(self.built.files[name])
        return path

    def test_a_re_run_is_byte_identical(self):
        again = pb.build(words(), SITE)
        self.assertEqual(again.files, self.built.files)

    def test_every_kind_channel_language_and_state_is_in_the_pack(self):
        kinds = {k['id']: k for k in self.pack['kinds']}
        self.assertEqual(tuple(kinds), KINDS)
        self.assertEqual((kinds['reminder']['grid'], kinds['cancelled']['grid']), ('booking_reminder', 'booking_cancelled'))
        self.assertEqual((kinds['lookupCode']['grid'], kinds['lookupCode']['channels']), ('security', ['sms', 'email']))
        self.assertIn('booker', kinds['booking']['states'])
        self.assertEqual(kinds['bookingTeacher']['states'], ['booker', 'minor', 'q', 'birth'])
        for kind_id, entry in kinds.items():
            kind = mp.Kind(kind_id, entry['to'], tuple(entry['channels']), entry['grid'], tuple(entry['states']))
            languages = ['en'] if kind_id == 'teamNotice' else ['en', 'hi', 'hi-Latn']
            # With the text chat among the ways: without it this test passed with no chat message at all (minor 12 of the
            # review of 23 December 2026).
            states = pb.states_of(entry['states'], chat='meeting' in entry['states'])
            self.assertEqual(any(s.get('meeting') == 'chat' for s in states), kind_id in ('booking', 'moved', 'reminder'))
            for state in states:
                for channel in entry['channels']:
                    for language in languages:
                        self.assertIn('|'.join((kind_id, channel, language, mp.state_key(kind, state))), self.pack['index'])
        for language in ('en', 'hi', 'hi-Latn'):
            self.assertIn('cal|calendar|' + language + '|-', self.pack['index'])

    def test_every_message_renders_in_every_state(self):
        pack = mp.parse(registered(self.pack))
        count = 0
        for entry in self.pack['kinds']:
            kind = pack.kinds[entry['id']]
            for key in sorted({k.split('|')[3] for k in pack.index if k.startswith(kind.id + '|')}):
                state = mp.state_from_key(kind, key)
                for channel in kind.channels:
                    for language in pack.languages:
                        if '|'.join((kind.id, channel, language, key)) not in pack.index:
                            continue
                        made = mp.render(pack, job_for(kind, channel, language, key, state))
                        self.assertNotRegex(made['text'], r'\{[A-Za-z0-9_]+\}')
                        if channel == 'sms':
                            self.assertTrue(mp.sms_fits(pack.limits, language, made['text']), (kind.id, language, key))
                        count += 1
        self.assertGreater(count, 700)

    def test_messages_are_laid_out_in_blocks_and_carry_her_every_detail(self):
        pack = mp.parse(registered(self.pack))
        kind = pack.kinds['bookingTeacher']
        state = mp.state_from_key(kind, 'birth+booker+minor+q')
        made = mp.render(pack, job_for(kind, 'whatsapp', 'en', 'birth+booker+minor+q', state))['text']
        blocks = made.split('\n\n')
        self.assertEqual(blocks[0], 'New booking for Thursday 17 December, 9:30 am.')
        for line in ('Name: Synthetic Visitor, 9 years', 'Booked by: Ravi Verma (parent)',
                     'Guardian agreed: 15 December 2026, 9:40 am', 'Birth: 12 April 1990, 6:30 am, Pune',
                     'Note: “Pain in the left knee for a week”'):
            self.assertIn(line, blocks[1].split('\n'))
        self.assertIn('visitor@example.test', blocks[1])
        self.assertTrue(all(': ' in line for block in blocks[1:] for line in block.split('\n')))
        email = mp.render(pack, job_for(kind, 'email', 'hi-Latn', 'birth+booker+minor+q', state))
        self.assertEqual(len(email['text'].split('\n\n')), 4)  # the opening, the person, the booking, the name
        visitor = pack.kinds['booking']
        state = mp.state_from_key(visitor, 'booker+other+visit')
        text = mp.render(pack, job_for(visitor, 'whatsapp', 'hi-Latn', 'booker+other+visit', state))['text']
        self.assertTrue(text.startswith('Namaste Ravi Verma ji, Synthetic Visitor ke liye'))
        self.assertIn('Kahan: Garden Clinic, 12 Lake Road, Sector 4', text)
        self.assertTrue(text.endswith('par sampark karein.'))

    def test_a_visitor_s_change_points_to_her_number_and_only_a_full_refund_owed_is_promised(self):
        # RD-203 (the cancellation rule, 23 December 2026): a cancellation that owes a full refund says so, in one
        # sentence, and only in the state `fullrefund`. Every other message still promises nothing.
        texts = [t['text'] for t in self.pack['templates'].values() if t['kind'] in ('booking', 'moved', 'cancelled', 'reminder')]
        self.assertIn('please contact {astroShort} at {herPhone}', '\n'.join(texts))
        money = re.compile(r'refund|money back|रिफ़ंड|paisa wapas', re.IGNORECASE)
        said = {'en': 'You will get a full refund.', 'hi': 'आपको पूरा रिफ़ंड मिलेगा।', 'hi-Latn': 'Aapko poora refund milega.'}
        owed = 0
        for key, keys in self.pack['index'].items():
            kind, channel, language, state = key.split('|')
            if kind not in ('booking', 'moved', 'cancelled', 'reminder'):
                continue
            body = '\n'.join(self.pack['templates'][k]['text'] for k in keys)  # every part, the subject and button too
            if 'fullrefund' in state.split('+'):
                self.assertEqual(kind, 'cancelled')
                self.assertIn(said[language], body, key)
                self.assertNotRegex(body.replace(said[language], ''), money, key)
                owed += 1
            else:
                self.assertNotRegex(body, money, key)
        self.assertEqual(owed, 27)
        self.assertNotRegex('\n'.join(texts), re.compile('refunded', re.IGNORECASE))

    def test_every_way_is_named_and_an_audio_call_by_how_the_customer_is_reached(self):
        pack = mp.parse(registered(self.pack))
        cases = {('phone', None): 'Phone call. Asha ji will call you.', ('phone', 'phone'): 'Phone call. Asha ji will call you.',
                 ('phone', 'whatsapp'): 'WhatsApp call. Asha ji will call you.',
                 ('chat', 'whatsapp'): 'WhatsApp chat. Asha ji will message you.'}
        for (way, channel), said in cases.items():
            for kind_id in ('booking', 'moved', 'reminder'):
                for medium in ('whatsapp', 'email'):
                    job = job_for(pack.kinds[kind_id], medium, 'en', way + '+self', {'meeting': way})
                    if channel:
                        job['snapshot']['booking']['contact_channel'] = channel
                    self.assertIn('How: ' + said, mp.render(pack, job)['text'], (way, channel, kind_id, medium))
            job = job_for(pack.kinds['bookingTeacher'], 'email', 'en', 'nobirth', {'meeting': way})
            if channel:
                job['snapshot']['booking']['contact_channel'] = channel
            text = mp.render(pack, job)['text']
            self.assertIn('How: ' + said.split('.')[0] + '\n', text)
            self.assertIn('+91 98', text.split('Contact: ')[1].split('\n')[0].replace('\u00a0', ' '))

    def test_a_website_whose_customers_cancel_by_themselves_says_so_beside_the_link(self):
        # The review of 23 December 2026 (minor 10): with `self_cancel` on, the messages still sent every customer who wants
        # to cancel to the phone. One member of the words file changes those lines, and nothing else.
        plain = mp.parse(registered(self.pack))
        chosen = pb.build(dict(words(), selfCancel=True), SITE).pack
        self.assertEqual(pb.limit_problems(chosen), [])
        own = mp.parse(registered(chosen))
        self.assertEqual(set(own.index), set(plain.index))
        said = {'en': ('To cancel, open My booking. To change the time, please contact Asha ji at ',
                       'To cancel, use the link below. To change the time, please contact Asha ji at '),
                'hi': ('रद्द करने के लिए “मेरी बुकिंग” खोलें। समय बदलने के लिए कृपया आशा जी से ',
                       'रद्द करने के लिए नीचे का लिंक खोलें। समय बदलने के लिए कृपया आशा जी से '),
                'hi-Latn': ('Cancel ke liye Meri booking kholein. Samay badalne ke liye kripya Asha ji se ',
                            'Cancel ke liye neeche ka link kholein. Samay badalne ke liye kripya Asha ji se ')}
        changed = 0
        for key in sorted(plain.index):
            kind_id, channel, language, state_key = key.split('|')
            if kind_id not in ('booking', 'moved', 'reminder') or channel == 'sms':
                self.assertEqual(chosen['index'][key], self.pack['index'][key], key)
                continue
            job = job_for(own.kinds[kind_id], channel, language, state_key, mp.state_from_key(own.kinds[kind_id], state_key))
            before, after = (mp.render(pack, job)['text'].replace('\u00a0', ' ') for pack in (plain, own))
            sentence = said[language][channel == 'email']
            self.assertIn(sentence, after, key)
            self.assertNotIn(sentence, before, key)
            other = [line for line in before.split('\n') if line not in after.split('\n')]
            self.assertEqual(len(other), 1, (key, other))
            changed += 1
        self.assertEqual(changed, 3 * 2 * 3 * 15)
        buttons = [t['items'] for t in chosen['templates'].values() if t['kind'] in ('booking', 'moved', 'reminder')
                   and (t['channel'], t['part']) in (('whatsapp', 'buttons'), ('email', 'links'))]
        self.assertTrue(buttons and all(any(x['u'] == 'myBooking' for x in items) for items in buttons), 'the link it names is there')
        self.assertEqual(pb.build(dict(words(), selfCancel=False), SITE).files, self.built.files)

    def test_no_unfinished_wording_and_no_names(self):
        patterns = names()
        for text in strings(self.words, skip=('samples', 'notes')):
            # "beta ya beti" is Hinglish for "son or daughter" (the relation words), not the English "beta".
            self.assertIsNone(UNFINISHED.search(text.replace('beta ya beti', '')), text)
            self.assertEqual([p.pattern for p in patterns if p.search(text)], [], text)
        for text in strings(self.words['notes']):
            self.assertEqual([p.pattern for p in patterns if p.search(text)], [], text)

    def test_hindi_and_hinglish_are_marked_for_the_native_check_in_the_notes_only(self):
        self.assertIn('native reader', self.words['notes']['native_check'])
        self.assertNotIn('native', json.dumps(self.pack, ensure_ascii=False))

    def test_the_registration_files(self):
        submissions = json.loads(self.built.files['whatsapp-templates.json'])
        bodies = {k for k, t in self.pack['templates'].items() if t['channel'] == 'whatsapp' and t['part'] == 'body'}
        self.assertEqual({s['pack_template_key'] for s in submissions}, bodies)
        for item in submissions:
            numbers = re.findall(r'\{\{(\d+)\}\}', item['body']['text'])
            self.assertEqual(len(item['body']['example']), len(set(numbers)))
            self.assertEqual(item['category'], 'UTILITY')
            language = item['pack_template_key'].split('.')[2]
            self.assertEqual(item['language'], {'en': 'en', 'hi': 'hi', 'hi-Latn': 'hi'}[language])
            for button in item['buttons']:
                self.assertTrue(button['url'].startswith('https://'))
                self.assertEqual(len(button['example']), button['url'].count('{{'))
        rows = list(csv.DictReader(io.StringIO(self.built.files['sms-templates.csv'].decode())))
        sms = {k for k, t in self.pack['templates'].items() if t['channel'] == 'sms'}
        self.assertEqual({r['pack_template_key'] for r in rows}, sms)
        self.assertTrue(all('{#var#}' in r['content'] and '{' not in r['content'].replace('{#var#}', '') for r in rows))
        sheet = list(csv.DictReader(io.StringIO(self.built.files['approved-ids.csv'].decode())))
        self.assertEqual(len(sheet), len(bodies) + len(sms))
        for row in sheet:
            if not row['name']:
                row['flow_id'] = 'Flow' + row['pack_template_key'][-6:]
        with_ids = tool.with_ids(self.pack, sheet)
        self.assertEqual(len(with_ids['registered']), len(sheet))
        mp.parse(with_ids)


if __name__ == '__main__':
    unittest.main()

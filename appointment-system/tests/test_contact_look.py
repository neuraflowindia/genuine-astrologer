"""The three emails of a contact message in the website's own look, and where the notice goes (2.0.0-rc.7, 094).

`contact_messages.own_look` and `notice_address`: with a pack that has a `look` the code, the thank-you and the notice are
drawn as the booking emails are, in the engine's own short words; the notice holds the whole message and everything the
visitor gave; nothing a visitor writes is read as our words or as code; without a look every byte stays as it was; and the
notice goes to the one address of the booking notices, or to the business's own.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import html
import re
import unittest
from unittest import mock
from uuid import uuid4

from appointment_system import contact_messages, message_pack
from appointment_system.contact import EnquiryInput
from appointment_system.contact_delivery import beyond_plain
from appointment_system.contact_messages import (NOTICE_FACTS, REPLY_TO, notice_address, open_message, render_contact_message,
                                                 seal_message)
from appointment_system.resend_email import EmailFailure, PER_MESSAGE_LIMIT
from appointment_system.serialization import canonical

from . import owed_message_pack
from .fixtures import installation
from .test_contact_protection import keys

VISITOR = 'visitor@example.test'
REFERENCE = '3f2b7c1e-5a4d-4e8f-9b6a-2c1d0e9f8a7b'


def pack():
    made = owed_message_pack.build()
    made['look'] = owed_message_pack.look()
    return message_pack.parse(owed_message_pack.redigest(made))


def enquiry(**changes):
    return {'name': 'Asha Verma', 'email': VISITOR, 'phone': '+919876543210', 'subject': 'Marriage', 'dob': '1994-03-02',
            'location': 'Jaipur', 'message': 'When is a good time?\n\nI was born at night.'} | changes


def job(kind, payload=None, **changes):
    payload = payload or enquiry()
    return {'id': str(uuid4()), 'request_id': REFERENCE, 'kind': kind, 'payload': payload, 'template_version': 2,
            'destination': notice_address() if kind == 'practice_notice' else payload['email']} | changes


def code_job(protection):
    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    _, encrypted = protection.challenge(REFERENCE, VISITOR, 1)
    code = protection.open_code(encrypted, REFERENCE, VISITOR, 1, expires)
    return job('verification', {'email': VISITOR}, code_ciphertext=encrypted, generation=1, code_expires_at=expires.isoformat(),
               code_format='v1'), code


def seen(page):
    """The words a reader of the page sees."""
    body = re.sub(r'<(style|title)\b.*?</\1>', ' ', page, flags=re.S)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', body)))


class OwnLook(unittest.TestCase):
    def test_the_three_emails_wear_the_website_s_look(self):
        protection = keys()
        verification, code = code_job(protection)
        made = {'verification': render_contact_message(verification, protection, pack()),
                'acknowledgement': render_contact_message(job('acknowledgement'), protection, pack()),
                'practice_notice': render_contact_message(job('practice_notice'), protection, pack())}
        for kind, message in made.items():
            with self.subTest(kind):
                self.assertIn(owed_message_pack.look()['colours']['card'].lower(), message['html'].lower())
                self.assertIn('width="64"', message['html'], 'the mark of a website with a look')
                self.assertNotIn('{', message['subject'] + message['text'], 'every blank is filled')
                self.assertNotIn(REFERENCE, message['text'] + message['html'], 'a reference nobody needs is left out')
        self.assertEqual(made['verification']['subject'], 'Your code for Example Practice')
        self.assertIn(code, made['verification']['text'])
        self.assertIn(code, seen(made['verification']['html']))
        self.assertEqual(made['acknowledgement']['subject'], 'Example Practice has your message')
        self.assertIn('Thank you, Asha Verma.', seen(made['acknowledgement']['html']))
        self.assertIn('I was born at night.', made['acknowledgement']['text'])
        self.assertEqual(made['practice_notice']['subject'], 'Message from Asha Verma: Marriage')

    def test_the_notice_says_everything_the_visitor_gave_and_nothing_empty(self):
        message = render_contact_message(job('practice_notice'), keys(), pack())
        for part in (message['text'], seen(message['html'])):
            for words in ('About', 'Marriage', 'Phone', '+919876543210', 'Email', VISITOR, 'Birth date', '2 March 1994', 'Place',
                          'Jaipur', 'When is a good time?', 'I was born at night.'):
                self.assertIn(words, part)
        self.assertIn('https://wa.me/919876543210', message['html'])
        bare = render_contact_message(job('practice_notice', enquiry(phone='', dob='', location='')), keys(), pack())
        for part in (bare['text'], seen(bare['html'])):
            for words in ('Phone', 'Birth date', 'Place', 'WhatsApp'):
                self.assertNotIn(words, part)
        self.assertNotIn('wa.me', bare['html'])
        self.assertEqual([contact_messages.said_date(value) for value in ('2001-12-31', '31/12/2001')], ['31 December 2001', '31/12/2001'])
        saved = enquiry()
        self.assertEqual({key for _, key in NOTICE_FACTS} | {'name', 'message'}, set(saved))
        # `source`, `kind` and `service_interest` are the page they came from and ids of ours, which only the room uses.
        self.assertEqual(set(EnquiryInput.model_fields) - {'request_id', 'source', 'kind', 'service_interest'}, set(saved),
                         'a new field of the form belongs in the notice')

    def test_nothing_a_visitor_writes_is_read_as_our_words_or_as_code(self):
        payload = enquiry(name='{brand} <b>Asha</b>', subject='{code}', location='<script>alert(1)</script>',
                          message='{visitor}\n?refund|money back\n<img src=x onerror=alert(1)>')
        for kind in ('acknowledgement', 'practice_notice'):
            with self.subTest(kind):
                message = render_contact_message(job(kind, payload), keys(), pack())
                self.assertIn('{brand} <b>Asha</b>', message['text'])
                for line in ('{visitor}', '?refund|money back', '<img src=x onerror=alert(1)>'):
                    self.assertIn(line, message['text'])
                for code in ('<script>', '<img src=x', '<b>Asha'):
                    self.assertNotIn(code, message['html'])
        self.assertNotIn('\n', message['subject'])

    def test_a_long_subject_line_is_cut_where_the_sender_would_refuse_it(self):
        message = render_contact_message(job('practice_notice', enquiry(name='अ' * 120, subject='ब' * 160)), keys(), pack())
        self.assertLessEqual(len(message['subject']), 200)
        self.assertTrue(message['subject'].endswith('…'))
        self.assertIn('ब' * 160, message['text'], 'the whole of it stands in the message')

    def test_a_message_of_four_thousand_letters_of_any_script_goes_out_whole(self):
        for letter in ('a', 'क', '🙏'):
            with self.subTest(letter):
                protection, waiting = keys(), job('practice_notice', enquiry(message=letter * 4000))
                message = render_contact_message(waiting, protection, pack())
                encrypted, digest = seal_message(protection, waiting, message)
                self.assertLessEqual(len(encrypted), 131072, 'the database keeps a sealed copy of this length (094)')
                again = open_message(protection, waiting | {'message_ciphertext': encrypted, 'message_digest': digest, 'message_format': 'v1'})
                self.assertEqual(again, message)
                self.assertIn(letter * 4000, again['text'])
                self.assertTrue(letter == 'a' or beyond_plain(again))
                self.assertLess(len(canonical(again)), PER_MESSAGE_LIMIT)

    def test_a_message_of_any_number_of_lines_and_signs_goes_out_whole(self):
        for name, written in (('one letter on each line', '\n'.join('a' * 2000)), ('with space between', '\n\n'.join('क' * 1300)),
                              ('quotes', '"' * 4000), ('marks of code', "<&'" * 1333), ('pictures', '🙏\n' * 2000), ('tabs', 'a\t' * 2000)):
            with self.subTest(name):
                self.assertLessEqual(len(written), 4000)
                protection = keys()
                for kind in ('practice_notice', 'acknowledgement'):
                    waiting = job(kind, enquiry(message=written, subject='"' * 150, name='"' * 100, location='"' * 200))
                    message = render_contact_message(waiting, protection, pack())
                    encrypted, digest = seal_message(protection, waiting, message)
                    self.assertLessEqual(len(encrypted), 131072)
                    self.assertEqual(open_message(protection, waiting | {'message_ciphertext': encrypted, 'message_digest': digest,
                                                                         'message_format': 'v1'}), message)

    def test_the_message_keeps_its_lines_and_the_space_between_them(self):
        message = render_contact_message(job('practice_notice', enquiry(message='One.\nTwo.\n\n \nThree.\n')), keys(), pack())
        self.assertIn('>One.<br>Two.<br><br>Three.</p>', message['html'])
        self.assertIn('\nOne.\nTwo.\nThree.\n', message['text'])

    def test_without_a_look_and_for_a_course_interest_the_plain_emails_stay_as_they_were(self):
        waiting = job('practice_notice')
        self.assertEqual(render_contact_message(waiting, keys()), render_contact_message(waiting, keys(), None))
        self.assertNotIn('Asha', render_contact_message(waiting, keys())['text'])
        interest = job('practice_notice', enquiry() | {'format': 3})
        self.assertEqual(render_contact_message(interest, keys(), pack()), render_contact_message(interest, keys()))


class WhereTheNoticeGoes(unittest.TestCase):
    def site(self, notices, owner='business@example.test'):
        declared = deepcopy(installation())
        declared['owners']['client_email'] = owner
        if notices is not None:
            declared['resource_notifications'] = notices
        return mock.patch.object(contact_messages, 'installation', return_value=declared)

    def test_to_the_one_address_of_the_booking_notices_else_to_the_business(self):
        for name, notices, expected in (
                ('none named', None, 'business@example.test'), ('an empty list', {}, 'business@example.test'),
                ('one person', {'asha': 'asha@example.test'}, 'asha@example.test'),
                ('two people, one inbox', {'asha': 'Desk@example.test', 'usha': 'desk@example.test'}, 'Desk@example.test'),
                ('two inboxes', {'asha': 'asha@example.test', 'usha': 'usha@example.test'}, 'business@example.test')):
            with self.subTest(name), self.site(notices):
                self.assertEqual(notice_address(), expected)

    def test_the_notice_goes_there_and_nowhere_else_and_a_reply_reaches_the_visitor(self):
        with self.site({'asha': 'asha@example.test'}):
            waiting = job('practice_notice')
            message = render_contact_message(waiting, keys(), pack())
            self.assertEqual((message['to'], message['reply_to']), (['asha@example.test'], VISITOR))
            self.assertTrue(beyond_plain(message), 'neither side of it is the address replies go to')
            # A job made before 094 was frozen with the business's own address: it still goes out.
            before = render_contact_message(waiting | {'destination': 'business@example.test'}, keys(), pack())
            self.assertEqual(before['to'], ['business@example.test'])
            for stranger in ('usha@example.test', REPLY_TO, '', None):
                with self.subTest(stranger), self.assertRaises(EmailFailure):
                    render_contact_message(waiting | {'destination': stranger}, keys(), pack())


if __name__ == '__main__':
    unittest.main()

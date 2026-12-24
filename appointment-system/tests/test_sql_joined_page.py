"""The website's own page over the joined whole of 2.0.0-rc.3 (`joined_site.Joined`): the package's browser modules, run by
`joined-page-native.mjs`, against the real application. What those modules say of a way's fee, the notice, the channel and
the money must be what the engine then books, asks for, gives back and refuses."""
from datetime import timedelta
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

from .child_stream import ChildLines
from .fixtures import installation
from .joined_site import ABROAD, CUSTOMER_PHONE, FEE, LONG_CHAT, LONG_FEE, OTHER_FEE, WAYS, Booking, Customer, Joined

NO_EMAIL = {'en': 'Please enter your email address.', 'hi-Latn': 'Kripya apna email address likhein.', 'hi': 'कृपया अपना ईमेल पता लिखें।'}


class Page(Joined):
    def browse(self, way, *, service='asha-first', language='en', phone=CUSTOMER_PHONE, picked='', by='link', changed_fee=None, before=None):
        """One visit, from opening the page to the cancelled booking: what the page said, the booking and the changes made."""
        customer = self.customer = Customer(self, phone=phone, language=language)
        starts = self.local(3, '15:00')
        settings = {key: installation()[key] for key in ('installation_id', 'environment')} | {
            'service_id': service, 'way': way, 'language': language, 'phone': phone, 'picked': picked, 'proof': by, 'abroad': ABROAD,
            'from': str(self.now().date()), 'start': starts[:19], 'offset': '+05:30', 'changed_fee': changed_fee is not None,
            'before_cancel': before}
        state = {}

        def step(name, row):
            if name == 'settings':
                return settings
            if name == 'change-fee':
                saved = self.saved('fees.save', change=lambda read: next(
                    item for item in read['services'] if item['id'] == service).update(fees={way: changed_fee}))
                self.assertEqual(saved.status_code, 200, saved.text)
            elif name == 'pay':
                booking = state['booking'] = Booking(customer, state['checkout'], state['answer'])
                self.assertEqual(booking.order, row['order'])
                booking.take()
                return {name: value for name, value in booking.signed(booking.payment).items() if name != 'request_id'}
            elif name == 'emailed-link':
                self.meetings_made()
                return {'hash': '#k=' + self.link_in(self.letter(self.posted(), customer.email))}
            elif name == 'emailed-code':
                return {'code': self.code_by_email()[0]}
            elif name == 'before-cancel':
                self.before(state['booking'], before)
            return {}
        node = os.environ.get('BOOKING_NODE_EXECUTABLE') or shutil.which('node')
        self.assertIsNotNone(node, 'Node is required for the page.')
        process = subprocess.Popen([node, str(Path(__file__).with_name('joined-page-native.mjs'))], stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        lines, finished, calls, deadline = ChildLines(process.stdout), None, [], time.monotonic() + 120
        try:
            while finished is None and time.monotonic() < deadline:
                line = lines.readline(timeout=1)
                if line is None:
                    if process.poll() is not None:
                        break
                    continue
                if not line:
                    break
                row, status, body = json.loads(line), 200, {}
                if row['path'] == 'test:finished':
                    finished = row
                elif row['path'].startswith('test:'):
                    body = step(row['path'].removeprefix('test:'), row)
                else:
                    status, body = self.answer(customer, row)
                    calls.append((row['path'].partition('?')[0], status, body.get('code') if status >= 400 else None))
                    if row['path'] == '/api/checkout' and status == 200:
                        state |= {'checkout': row['body'], 'answer': body}
                process.stdin.write(json.dumps({'id': row['id'], 'status': status, 'body': body}) + '\n')
                process.stdin.flush()
            if finished is None and process.poll() is None:
                process.kill()
            _, error = process.communicate(timeout=10)
            self.assertEqual(process.returncode, 0, error[-3000:] + '\n' + json.dumps(calls))
            self.assertIsNotNone(finished, calls)
        finally:
            lines.close()
            if process.poll() is None:
                process.kill()
                process.wait()
            for stream in (process.stdin, process.stdout, process.stderr):
                stream.close()
        self.calls = calls
        return finished['said'], state['booking']

    def answer(self, customer, row):
        """The page's own request, with the browser's cookie, answered by the application."""
        self.quiet()
        headers = {'Origin': customer.headers['Origin']} | ({'X-Booking-Receipt': row['receipt']} if row.get('receipt') else {})
        answer = customer.http.post(row['path'], json=row['body'], headers=headers) if 'body' in row else \
            customer.http.get(row['path'], headers=headers)
        return answer.status_code, answer.json()

    def before(self, booking, what):
        """What happens between the page showing the cancel button and the customer pressing it."""
        if what == 'late':
            self.slide(booking, (self.now() + timedelta(hours=3)).isoformat())
        elif what == 'moved':
            moved = self.change('bookings.move', {'claim_id': booking.claim(), 'expected_revision': booking.row()['revision'],
                                                  'starts_at': self.local(5, '11:00'), 'asked_by': 'provider'})
            self.assertEqual(moved.status_code, 200, moved.text)
        else:
            saved = self.saved(change=lambda settings: settings.update(self_cancel=False))
            self.assertEqual(saved.status_code, 200, saved.text)

    def agrees(self, said, booking, way, language, *, fee, reach, name, before=None):
        """What every page says alike, and what the engine and the company made of it."""
        self.assertEqual(said['ways'], {'required': True, 'kinds': list(WAYS)})
        self.assertEqual(said['routes'], {'required': False, 'routes': ['online']})
        self.assertEqual(said['before'], before or {'amount_paise': FEE, 'from': False})
        self.assertEqual(said['reach'], reach)
        self.assertEqual(said['held'], [fee, fee, way, reach['channel']])
        self.assertEqual((said['name'], said['paid'], said['no_email']), (name, fee, NO_EMAIL[language]))
        self.assertGreaterEqual(said['starts_a_day'], 24)
        self.assertGreater(said['waits']['band'], 0, 'a night start inside its own notice')
        row = booking.row()
        self.assertEqual((row['service_snapshot']['meeting'], row['contact_channel'], row['amount_paise'], row['language']),
                         (way, reach['channel'], fee, language))
        self.assertEqual(self.db.value('SELECT count(*) FROM appointment_system.bookings;'), 1, 'a refused form booked nothing')

    def cancelled(self, booking, verdict, amount):
        self.assertEqual(booking.row()['state'], 'cancelled')
        item, = self.to_do(booking)
        self.assertEqual((item['verdict'], item['refund_paise']), (verdict, amount))
        self.assertTrue(self.offered(booking.row()['starts_at'], booking.body['service_id']))

    def test_a_chat_by_the_link(self):
        said, booking = self.browse('chat')
        self.agrees(said, booking, 'chat', 'en', fee=FEE, reach={'channels': ['whatsapp'], 'channel': 'whatsapp', 'choose': False},
                    name='WhatsApp chat')
        self.assertEqual((said['button'], said['offer']), ('Cancel booking', 'You will get ₹450 back.'))
        self.assertEqual(said['done'], 'Your booking is cancelled. You will get ₹450 back. We are sending you an email.')
        self.cancelled(booking, 'refund', FEE)

    def test_a_call_on_whatsapp_by_the_code(self):
        said, booking = self.browse('phone', language='hi', picked='whatsapp', by='code')
        self.agrees(said, booking, 'phone', 'hi', fee=FEE, reach={'channels': ['phone', 'whatsapp'], 'channel': 'whatsapp', 'choose': True},
                    name='व्हाट्सऐप कॉल')
        self.assertEqual(said['unreachable'], 'इस नंबर पर हम आपसे इस तरह संपर्क नहीं कर सकते। कृपया नंबर जाँचें, या कोई और तरीका चुनें।')
        self.assertEqual((said['channel'], said['offer']), ('email', 'आपको ₹450 वापस मिलेंगे।'))
        self.assertEqual(said['done'], 'आपकी बुकिंग रद्द हो गई है। आपको ₹450 वापस मिलेंगे। हम आपको ईमेल भेज रहे हैं।')
        self.cancelled(booking, 'refund', FEE)

    def test_a_call_abroad(self):
        said, booking = self.browse('phone', language='hi-Latn', phone=ABROAD)
        self.agrees(said, booking, 'phone', 'hi-Latn', fee=FEE, reach={'channels': ['whatsapp'], 'channel': 'whatsapp', 'choose': False},
                    name='WhatsApp call')
        self.assertEqual(said['offer'], 'Aapko ₹450 wapas milenge.')
        self.cancelled(booking, 'refund', FEE)

    def test_moved_while_the_page_is_open(self):
        """The room moves the booking to another time; the page asks again for the time it is now, then cancels that."""
        said, booking = self.browse('google_meet', language='hi-Latn', by='code', before='moved')
        self.agrees(said, booking, 'google_meet', 'hi-Latn', fee=FEE, reach={'channels': [], 'channel': None, 'choose': False}, name='')
        self.assertEqual(said['offer_now'], 'Aapko ₹450 wapas milenge.')
        self.same(booking.row()['starts_at'], self.local(5, '11:00'))
        self.cancelled(booking, 'refund', FEE)

    def test_a_new_fee_and_a_late_cancel(self):
        """The chat's own fee is changed while the form is open; then the time for a refund ends while "My booking" is."""
        said, booking = self.browse('chat', service='asha-long', changed_fee=OTHER_FEE, before='late')
        self.agrees(said, booking, 'chat', 'en', fee=OTHER_FEE, reach={'channels': ['whatsapp'], 'channel': 'whatsapp', 'choose': False},
                    name='WhatsApp chat', before={'amount_paise': LONG_CHAT, 'from': True})
        self.assertEqual((said['fee'], said['changed']), (LONG_CHAT, [
            'The consultation details have changed. Please review your choice again.', OTHER_FEE, {'amount_paise': OTHER_FEE, 'from': True}]))
        self.assertLess(OTHER_FEE, LONG_FEE)
        self.assertEqual((said['offer'], said['offer_now']), ('You will get ₹600 back.', 'You will not get your money back. '
                                                              'You can still move it to another time, once. Please contact us.'))
        self.assertEqual(said['done'], 'Your booking is cancelled. You will not get your money back. We are sending you an email.')
        item, = self.to_do(booking)
        self.assertEqual((booking.row()['state'], item['verdict'], item['refund_paise']), ('cancelled', 'no_refund', 0))

    def test_switched_off_while_the_page_is_open(self):
        said, booking = self.browse('phone', before='closed')
        self.agrees(said, booking, 'phone', 'en', fee=FEE, reach={'channels': ['phone', 'whatsapp'], 'channel': 'phone', 'choose': True},
                    name='Phone call')
        self.assertEqual(said['closed'], 'This booking can no longer be cancelled here. Please contact us.')
        self.assertEqual((booking.row()['state'], self.to_do(booking)), ('confirmed', []))

"""One older website, walked the same way in two releases (`test_sql_joined_previous.py` runs this file and compares).

    python joined_walk.py <book|after> <state file> <answers file> <starting words> <first day>

Run from a release's own folder: its engine, its `tests` helpers and its migrated target (`BOOKING_SQL_TEST_TARGET`). Only
`joined_site.py`, which needs nothing newer than 2.0.0-rc.2, comes from beside this file. The website uses no member that
2.0.0-rc.3 added. `book` makes the website and its bookings and writes what a browser and the payment company would keep
into the state file; `after`, another process, goes on from there, so it can also be the next release on the same data.
Every answer is written by its name, with what no two runs share (ids, tokens, moments) replaced by its place."""
import json
import os
import re
import sys
from copy import deepcopy
from datetime import date, timedelta
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from uuid import uuid4

HERE = Path(__file__).resolve().parent
sys.path[:] = [os.getcwd(), str(Path(os.getcwd(), 'engine'))] + [item for item in sys.path if Path(item or '.').resolve() != HERE]
import tests  # noqa: E402  (the release's own)

specification = spec_from_file_location('tests.joined_site', HERE / 'joined_site.py')
site = module_from_spec(specification)
sys.modules['tests.joined_site'] = site
specification.loader.exec_module(site)
from tests.settings_v3_cases import IN_PERSON, base  # noqa: E402
from tests.test_plug_end_to_end import Person, Session  # noqa: E402
from tools.checks.sql_target import literal  # noqa: E402
from tools.format3 import pack_builder  # noqa: E402

OFFICE_HOURS = [{'weekday': day, 'start': '09:00', 'end': '20:00', 'start_grace_minutes': 0, 'extra_starts': []} for day in range(7)]
MADE_UP = (  # what no two runs share, most particular first
    ('token', r'l1\.[A-Za-z0-9]+\.[A-Za-z0-9_-]+\.[a-f0-9]+'), ('id', r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'),
    ('digest', r'\b[0-9a-f]{64}\b'), ('provider', r'\b(?:pay|order|rfnd)_[A-Za-z0-9]{14}\b'), ('uid', r'\b[a-v0-9]{20,64}(?=@)'),
    ('moment', r'\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d\.\d+(?:\+00:00|\+05:30|Z)?'), ('stamp', r'(?<=DTSTAMP:)\d{8}T\d{6}Z|\b\d{8}T\d{4}(?!00)\d\dZ'),
    ('number', r'(?<![\d+])\d{4} ?\d{4}(?![\dT])'), ('receipt', r'\b(?:AS|ME)/\d\d-\d\d/\d+'))


def older(**changes):
    """Asha takes money both ways and refunds until 24 hours before; Meera is talked to. Nothing newer than 2.0.0-rc.2."""
    value = base()
    asha = value['providers'][0]
    asha['payment']['direct'] = True
    asha['cancellation'] = {'rule': 'free_until', 'hours': 24}
    meera = deepcopy(asha) | {'id': 'meera', 'names': {'hi': 'मीरा जी', 'en': 'Meera ji'}, 'cancellation': {'rule': 'talk', 'hours': None}}
    meera['payment'].pop('direct')
    meera['seller'] = meera['seller'] | {'receipt_prefix': 'ME', 'email': site.NOTIFY['meera'],
                                         'legal_name': {'hi': 'मीरा शर्मा', 'en': 'Meera Sharma'}}
    first = value['services'][0]
    value['providers'].append(meera)
    value['services'] = [deepcopy(first) | {'meetings': ['google_meet', 'phone', 'in_person'], 'location': deepcopy(IN_PERSON)},
                         deepcopy(first) | {'id': 'meera-first', 'provider_id': 'meera', 'names': {'hi': 'बातचीत', 'en': 'Talk'}}]
    value['languages'] = ['en', 'hi', 'hi-Latn']
    value['messages']['grid']['booking_reminder'] = {'whatsapp': True, 'sms': True, 'email': True}
    return site.BusinessSettings.parse(site.three(value | changes)).document


class Walk(site.Joined):
    website = staticmethod(older)
    times = {'asha': OFFICE_HOURS, 'meera': site.MORNINGS}
    first = answers = None

    # ---------- what is written down ----------

    def keep(self, name, value):
        """An answer under its name: an HTTP answer with its status, a letter with its words and its files."""
        if hasattr(value, 'status_code'):
            value = {'status': value.status_code, 'body': value.json(), 'cache': value.headers.get('cache-control')}
        if ' bookings.range ' in name:  # a day's list is paged by its random ids: their order says nothing
            value['body']['items'].sort(key=lambda item: (item['starts_at'], item['resource_id'], item['kind']))
        assert name not in self.answers, name
        self.answers[name] = value

    def keep_letters(self, name):
        letters = []
        for letter in self.posted():
            letter = {key: value for key, value in letter.items() if key != 'key'}
            for item in letter.get('attachments', ()):
                item['content'] = site.parted(site.base64.b64decode(item['content']).decode('utf-8'))
            letters.append(letter)
        # The same words to the same person twice are one letter here, and how many came twice is an answer of its own.
        once = {json.dumps([letter['to'], letter['subject'], letter['text'], letter['html']]): letter for letter in letters}
        self.keep(name + ' twice', len(letters) - len(once))
        self.keep(name, sorted(once.values(), key=lambda letter: (letter['to'], letter['subject'], letter['text'])))

    def day(self, days):
        return str(self.first + timedelta(days=days))

    def at(self, days, clock='10:00'):
        return self.day(days) + 'T' + clock + ':00+05:30'

    # ---------- the parts both halves read ----------

    def reads(self, when, bookings):
        """Everything the page, "My booking" and the room read, as the master, the owner and an adviser."""
        # The Sheets lane is not run here, and what waits for it is on the master's list after five minutes, however fast the walk is.
        self.db.sql("UPDATE appointment_system.delivery_jobs SET next_attempt_at=clock_timestamp()+interval '1 hour' WHERE recipient_role LIKE "
                    "'%sheet' AND state='pending';")
        self.keep(when + ' public read', self.read())
        for service in ('asha-first', 'meera-first'):
            for days in (2, 3, 4, 5, 22):
                self.keep(f'{when} free times {service} {days}', Customer(self).free(service, self.day(days)))
        people = {'master': self.master, 'owner': Session(Person('client_owner')), 'asha': Session(Person('client_staff', 'asha')),
                  'meera': Session(Person('client_staff', 'meera'))}
        for who, session in people.items():
            for action, body in ([('plug.hello', {}), ('site.state', {}), ('website.read', {}), ('hours.read', {}), ('fees.read', {}),
                                  ('payments.list', {}), ('messages.state', {}), ('inquiries.list', {})] +
                                 [('bookings.range', {'day': self.day(days)}) for days in (2, 3, 4, 5, 6)] +
                                 [('bookings.find', {'reference': booking.request}) for booking in bookings.values()]):
                self.keep(f'{when} {who} {action} {list(body.values())[0] if action == "bookings.range" else ""}' +
                          ('' if action != 'bookings.find' else next(name for name, item in bookings.items() if item.request == body['reference'])),
                          self.send(session, action, body))
            for name, booking in bookings.items():
                self.keep(f'{when} {who} bookings.detail {name}', self.send(session, 'bookings.detail', {'claim_id': booking.claim()}))
        for name, booking in bookings.items():
            self.keep(f'{when} link {name}', booking.opened())
            self.keep(f'{when} receipt {name}', booking.customer.post('/api/checkout/status', {'request_id': booking.request}))

    def form(self, when, customer):
        """The name-and-number form: the list, then the one chosen."""
        customer.context()
        body = {'full_name': customer.name, 'phone': customer.phone}
        listed = customer.post('/api/booking/details', body)
        self.keep(when + ' form', listed)
        for place, item in enumerate(listed.json().get('bookings', [])):
            self.keep(f'{when} form {place}', customer.post('/api/booking/details', body | {'request_id': item['request_id']}))

    # ---------- the first half ----------

    def book(self):
        self.setUp()
        people = {'one': Customer(self), 'two': Customer(self, phone='+919876500061', email='second@example.com', language='hi', name='दूसरे ग्राहक'),
                  'abroad': Customer(self, phone=site.ABROAD, email='corrected@example.com', language='hi-Latn', name='Third Visitor')}
        one, two, abroad = people.values()
        made = {}
        for customer in people.values():
            customer.page()
        made['meet'] = one.book('asha-first', 'google_meet', self.at(3), payment='online')
        # A payment at the consultation has a promise of its own; the page that does not know it is told.
        told = two.checkout(two.body('asha-first', 'phone', self.at(3, '12:00'), payment='direct', turnstile_token='passed'))
        self.keep('refused other promise', told)
        made['direct'] = two.reserve('asha-first', 'phone', self.at(3, '12:00'), payment='direct', turnstile_token='passed',
                                     promise=told.json()['promise_digest'])
        made['visit'] = abroad.book('asha-first', 'in_person', self.at(4), payment='online')
        made['talk'] = Customer(self).book('meera-first', None, self.at(4), email=None)
        made['other'] = Customer(self, language='hi').book('asha-first', 'phone', self.at(5), payment='online', booking_for='other',
                                                         declaration=True, booker_name='Synthetic Booker', relation='parent')
        made['held'] = Customer(self).reserve('asha-first', 'phone', self.at(6), payment='online')
        for name, booking in made.items():
            self.keep('checkout ' + name, booking.answer)
        # What each refuses.
        for place, (name, values, changes) in enumerate((
                ('no route', ('asha-first', 'phone', self.at(7)), {}),
                ('taken', ('asha-first', 'phone', self.at(3)), {'payment': 'online'}),
                ('promise', ('asha-first', 'phone', self.at(7)), {'payment': 'online', 'promise': '0' * 64}),
                ('way', ('meera-first', 'phone', self.at(7)), {}),
                ('hour', ('asha-first', 'phone', self.at(7, '21:00')), {'payment': 'online'}),
                ('soon', ('asha-first', 'phone', (self.now() + timedelta(minutes=30)).replace(second=0, microsecond=0).isoformat()), {'payment': 'online'}),
                ('details', ('asha-first', 'phone', self.at(7)), {'payment': 'online', 'birth_date': None}),
                ('route', ('meera-first', None, self.at(7)), {'payment': 'direct', 'turnstile_token': 'passed'}),
                ('direct without a check', ('asha-first', 'phone', self.at(7)), {'payment': 'direct', 'promise': told.json()['promise_digest']}))):
            ask = Customer(self, phone=f'+91987650007{place}')
            self.keep('refused ' + name, ask.checkout(ask.body(*values, **changes)))
        # Two meetings and a visit in her calendar; since 093 her two calls too (the older release has no copies of them).
        calls = self.db.scalar("SELECT to_regprocedure('appointment_system.calendar_copy(appointment_system.bookings)') IS NOT NULL;")
        self.assertEqual(self.meetings_made(), 5 if calls == 't' else 3)
        self.keep_letters('letters booked')
        self.form('booked', one)
        self.reads('booked', made)
        return people, made

    # ---------- the second half, on the same data ----------

    def after(self, people, made):
        one, two, abroad = people.values()
        self.reads('later', made)
        self.keep('held paid', made['held'].pay())
        # Moved by the room, once with everything said twice; a correction; a day off.
        move = {'operation_id': str(uuid4()), 'claim_id': made['meet'].claim(), 'expected_revision': 1, 'starts_at': self.at(5, '15:00'), 'reason': 'Moved'}
        for name in ('move', 'move again'):
            self.keep(name, self.send(self.master, 'bookings.move', move))
        self.keep('move changed', self.send(self.master, 'bookings.move', move | {'operation_id': str(uuid4())}))
        self.keep('move taken', self.change('bookings.move', {'claim_id': made['meet'].claim(), 'expected_revision': 2, 'starts_at': self.at(4)}))
        self.keep('correction', self.change('bookings.correct_contact', {
            'reference': made['visit'].request, 'expected_revision': 1, 'verification_confirmed': True, 'phone': '+919876500062',
            'email': 'corrected@example.com', 'verified_payment_id': made['visit'].payment['id']}))
        self.keep('day off', self.change('bookings.close_time', {'resource_id': 'asha', 'starts_at': self.at(5, '00:00'), 'ends_at': self.at(6, '00:00')}))
        self.meetings_made()
        self.keep_letters('letters moved')
        self.reads('moved', made)
        # Part of the money back, then the cancels: the master's with and without a word on who asked, a client's before the start.
        made['visit'].give_back(20000)
        owner = Session(Person('client_owner'))
        self.keep('cancel by the owner', self.change('bookings.cancel', {'claim_id': made['other'].claim(), 'expected_revision': 1}, session=owner))
        self.keep('cancel by the owner naming', self.change('bookings.cancel', {'claim_id': made['other'].claim(), 'expected_revision': 1,
                                                                                 'asked_by': 'visitor'}, session=owner))
        for name, asked in (('visit', {'asked_by': 'visitor'}), ('talk', {}), ('direct', {'asked_by': 'provider'})):
            self.keep('cancel ' + name, self.change('bookings.cancel', {'claim_id': made[name].claim(), 'expected_revision': made[name].row()['revision']} | asked))
        # The adviser's own after the start.
        self.db.sql("SET session_replication_role=replica;UPDATE appointment_system.bookings SET created_at=created_at-interval '3 days',"
                    "hold_expires_at=hold_expires_at-interval '3 days' WHERE id=" + literal(made['other'].id) + ';')
        self.slide(made['other'], (self.now() - timedelta(hours=1)).isoformat())
        self.keep('did not take place', self.change('bookings.cancel', {'claim_id': made['other'].claim(), 'expected_revision': 1}, session=owner))
        self.meetings_made()
        self.keep_letters('letters cancelled')
        del made['other']  # its start is this run's own moment
        self.reads('cancelled', made)
        reference = made['visit'].request
        for name, outcome in (('refund closed', 'refund_made'), ('refund closed again', 'refund_made'), ('refund closed otherwise', 'no_refund')):
            self.keep(name, self.send(self.master, 'payments.done', {'operation_id': str(uuid4()), 'kind': 'refund_owed', 'reference': reference,
                                                                     'outcome': outcome}))
        self.form('cancelled', one)
        # The settings: a fee, the notice, a rule and the codes; the page that read the old ones is told.
        old = self.promise('asha-first')

        def fee(settings):
            settings['services'][0]['pricing']['amount_paise'] = 65000

        def rules(settings):
            settings.update(notice_minutes=1440, lookup='code')
            settings['providers'][0]['cancellation'] = {'rule': 'one_change', 'hours': 12}
        self.keep('fees saved', self.saved('fees.save', change=fee))
        self.keep('website saved', self.saved(change=rules))
        fresh = Customer(self, phone='+919876500063')
        self.keep('refused old promise', fresh.checkout(fresh.body('asha-first', 'phone', self.at(7), payment='online', promise=old)))
        made['new'] = fresh.book('asha-first', 'phone', self.at(7), payment='online')
        self.keep('checkout new', made['new'].answer)
        # "My booking" by a code.
        self.keep('form shut', one.post('/api/booking/details', {'full_name': one.name, 'phone': one.phone}))
        grant, letter = self.grant(one)
        self.keep('code letter', {name: re.sub(r'(?<!\d)\d{6}(?!\d)', '<code>', letter[name]) for name in ('subject', 'text', 'html')})
        self.keep('code list', one.post('/api/booking/lookup/list', {'grant': grant}))
        for name in ('meet', 'held'):
            self.keep('code ' + name, one.post('/api/booking/lookup/list', {'grant': grant, 'request_id': made[name].request}))
        # Money that came after the hold.
        late = Customer(self, phone='+919876500064').reserve('meera-first', None, self.at(8))
        late.take()
        self.db.sql("UPDATE appointment_system.bookings SET hold_expires_at=created_at+interval '1 millisecond' WHERE id=" + literal(late.id) + ';')
        self.keep('late payment', late.tell())
        made['late'] = late
        # The reminders, brought forward.
        self.meetings_made()
        self.keep_letters('letters at the end')
        self.db.sql("UPDATE appointment_system.delivery_jobs SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE kind='booking_reminder' AND state='pending';")
        self.keep_letters('letters reminding')
        self.reads('end', made)


Customer = site.Customer


def same_for_all(answers):
    """What no two runs share, by its first place: `<id 3>`. A booking's own start and end stay as they are."""
    seen = {}

    def place(kind):
        def named(match):
            known = seen.setdefault(kind, {})
            return '<' + kind + '>' if kind in ('moment', 'stamp') else '<%s %d>' % (kind, known.setdefault(match.group(0).replace(' ', ''), len(known) + 1))
        return named

    def told(value):
        if type(value) is dict:
            return {told(name): told(item) for name, item in value.items()}
        if type(value) is list:
            return [told(item) for item in value]
        if type(value) is str:
            value = value.replace('\xa0', ' ')
            for kind, pattern in MADE_UP:
                value = re.sub(pattern, place(kind), value)
        return value
    return told(answers)


def main(part, state, answers, words, first):
    Walk.words = pack_builder.read_words(Path(words).read_bytes())
    Walk.first, Walk.answers = date.fromisoformat(first), {}
    Walk.setUpClass()
    walk = Walk('book')
    saved, company = Path(state), Walk.pretend
    if part == 'book':
        people, made = walk.book()
        saved.write_text(json.dumps({
            'people': {name: remembered(customer) for name, customer in people.items()},
            'made': {name: {'customer': remembered(booking.customer), 'body': booking.body, 'answer': booking.answer,
                            'payment': (booking.payment or {}).get('id')} for name, booking in made.items()},
            'company': {'orders': company.orders, 'payments': company.payments, 'refunds': company.refunds}}))
    else:
        kept = json.loads(saved.read_text())
        company.orders = {name: (tuple(owner), order) for name, (owner, order) in kept['company']['orders'].items()}
        company.payments, company.refunds = kept['company']['payments'], kept['company']['refunds']
        walk.room_key, walk.http, walk.app, walk.master = site.room.KEY, Walk.http, Walk.app, Session(Person('master'))
        people = {name: recalled(walk, value) for name, value in kept['people'].items()}
        made = {}
        for name, value in kept['made'].items():
            made[name] = site.Booking(recalled(walk, value['customer']), value['body'], value['answer'])
            made[name].payment = company.payments.get(value['payment'])
        walk.after(people, made)
    Path(answers).write_text(json.dumps(same_for_all(walk.answers), ensure_ascii=False, indent=1, sort_keys=True))


def remembered(customer):
    return {'phone': customer.phone, 'email': customer.email, 'language': customer.language, 'name': customer.name,
            'receipt': customer.headers['x-booking-receipt'], 'cookies': dict(customer.http.cookies)}


def recalled(walk, value):
    customer = Customer(walk, **{name: value[name] for name in ('phone', 'email', 'language', 'name')})
    customer.headers['x-booking-receipt'] = value['receipt']
    for name, cookie in value['cookies'].items():
        customer.http.cookies.set(name, cookie)
    return customer


if __name__ == '__main__':
    main(*sys.argv[1:])

"""The rows of `test_upgrade_from_2x`: a website of the earlier 2.x release with everything in it, all invented.

This file never runs from its own release. `test_upgrade_from_2x` copies it to a scratch folder and runs the copy
inside the earlier release's folder, with that release's own code, functions and fixtures
(`python -m unittest upgrade_2x_rows`), on a database that release's own tool has just made. Every row is made through
the engine's own functions where they can make it; only instants are moved directly, because a test cannot wait a day.

Nothing is cleaned up at the end: the rows staying is the point. What later steps need to find them again (bookings by
name, a visitor's receipt secret, a lookup's context and grant) is written to the file `UPGRADE_FACTS` names.
"""
import json
import os
from pathlib import Path
from uuid import uuid4

from tools.checks.sql_target import literal
from tools.format3 import pack_builder
from tests import test_plug_end_to_end as website
from tests.plug_fixtures import lease
from tests.settings_v3_cases import IN_PERSON, provider, service
from tests.sql_public_read import READER
from tests.sql_settings_v3 import WEB, booking_profile
from tests.test_default_words import registered, words
from tests.test_sql_booking_lookup import LookupFixture
from tests.test_sql_interests_v3 import InterestV3Fixture, interest
from tests.test_sql_owed_outbox_events import EventsFixture

RELEASE = json.loads(Path('release.json').read_text())
WAYS = ('google_meet', 'phone', 'in_person')
RULES = ({'rule': 'talk', 'hours': None}, {'rule': 'free_until', 'hours': 24}, {'rule': 'one_change', 'hours': 12})


class Kept:
    """No clean-up: what this makes is what the upgrade meets."""

    def addCleanup(self, function, *arguments, **values):
        pass

    @classmethod
    def addClassCleanup(cls, function, *arguments, **values):
        pass


class Rows(Kept, LookupFixture, EventsFixture):
    def go_direct(self, *who):
        """`MeetV3Fixture` starts with no Google calendar; without hers nobody can book Asha."""
        self.calendar('asha')
        super().go_direct(*who)

    def test_everything_a_website_of_this_release_holds(self):
        self.facts = {'bookings': {}, 'epoch': self.epoch, 'release': RELEASE['release']}
        self.installation()
        self.codes()
        self.website()
        self.booked_every_way()
        self.paid_under_every_rule()
        self.held_and_expired()
        self.moved_and_cancelled()
        self.money()
        self.enquiries_and_closures()
        self.mid_flight()
        self.finish()

    # ---- the website ----

    def installation(self):
        """The stored installation as an installed website has it (every login declared, the installing one too)."""
        declared = website.declared()
        for name in ('resource_notifications', 'resource_calendars'):
            declared[name] = {person: address for person, address in declared[name].items() if person in ('asha', 'meera')}
        declared['database_targets']['migration'] = dict(declared['database_targets']['web'], role='postgres', pooling=False)
        declared['database_targets']['public_read'] = dict(declared['database_targets']['web'], role=READER)
        self.db.sql('UPDATE appointment_system.installation SET specification=' + literal(declared) + '::jsonb WHERE singleton;')

    def website(self):
        """Two people: Asha, paid online or directly and in one way; Meera, paid directly, in all three ways. The messages
        are this release's own starting words, every one registered."""
        origin = self.db.scalar("SELECT appointment_system.installation_value('origin');")
        self.load(registered(pack_builder.build(words(), origin).pack))
        self.keep('lookup', {'booking': self.first})
        self.document['providers'].append(provider('meera', names={'hi': 'मीरा जी', 'en': 'Meera ji'}))
        self.document['services'].append(service('meera-first', 'meera', meetings=list(WAYS)))
        self.document['location'] = IN_PERSON
        self.document['ages'] = {'asked': True, 'adult_from': 18}
        self.document['booking_verification']['sms'] = False
        self.document['lookup'] = 'code'
        self.document['messages']['grid']['booking_reminder'] = {'whatsapp': True, 'sms': True, 'email': True}
        for entry in self.document['providers']:
            entry['payment'] = {'online': entry['id'] == 'asha', 'direct': True, 'direct_note': entry['payment']['direct_note']}
        self.use(self.document)
        for name in ('asha', 'meera'):
            self.fill(name, booking_profile())
            self.calendar(name)
        self.connect_account('asha')

    def rule(self, rule):
        self.set_provider('asha', cancellation=rule)

    def keep(self, name, made):
        row = self.db.value('SELECT jsonb_build_object(\'booking\',b.id,\'request\',b.request_id,\'number\',b.booking_number,'
                            '\'context\',b.context_id,\'claim\',(SELECT c.id FROM appointment_system.slot_claims c WHERE '
                            'c.booking_id=b.id ORDER BY c.released_at NULLS FIRST LIMIT 1)) FROM appointment_system.bookings b '
                            'WHERE b.id=' + literal(made['booking']) + ';')
        self.facts['bookings'][name] = row
        return row

    # ---- one-time codes and "My booking" ----

    def codes(self):
        """A booking code asked and checked, one asked and not checked, a lookup opened and one half way."""
        self.verified(self.context(), '+919876500001')
        self.start(self.context(), '+919876500002')
        context = self.context()
        grant = self.granted(context)
        self.facts['lookup'] = {'context': context, 'grant': grant}
        waiting = self.context()
        self.facts['lookup_waiting'] = {'context': waiting, 'challenge': self.lookup_start(waiting, '+919876500003')['challenge']}

    # ---- bookings ----

    def meera(self, name, local, day, **changes):
        # Each visitor has their own number: the engine limits direct bookings per phone.
        self.phones = getattr(self, 'phones', 10) + 1
        values = {'phone': '+9198765001' + str(self.phones), 'payment': 'direct', 'age_years': 40} | changes
        values = {key: value for key, value in values.items() if value is not None}
        return self.keep(name, self.booked(day, local, 'meera', **values))

    def booked_every_way(self):
        for index, way in enumerate(WAYS):
            self.meera('direct_' + way, ('10:00', '10:30', '11:15')[index], 2 + index, meeting=way, email='visitor@example.test')
        self.meera('for_other', '10:00', 6, meeting='phone', booking_for='other', declaration=True, booker_name='Ravi Menon',
                   relation='spouse', age_years=34)
        self.meera('for_child', '11:15', 6, meeting='google_meet', booking_for='other', declaration=True,
                   booker_name='Ravi Menon', relation='child', age_years=9, guardian=True)

    def online(self, name, local, day, *, pay=True, order=True, **changes):
        draft = self.draft(start=self.at(local, self.local_day(day)),
                           **{'payment': 'online', 'promise': self.online_promise(), 'age_years': 40,
                              'email': 'visitor@example.test'} | changes)
        answer = self.reserve(draft)
        self.assertEqual(answer['code'], 'reserved', answer)
        booking = answer['booking_id']
        made = self.keep(name, {'booking': booking})
        made['receipt'] = draft['receipt']
        if order:
            made['order'] = 'order_' + name.replace('_', '')
            pair = literal(draft['context']) + ',' + literal(booking)
            self.assertEqual(self.db.scalar('SELECT appointment_system.start_order_creation(' + pair + ');', role=WEB), 't')
            self.assertEqual(self.db.scalar('SELECT appointment_system.record_order_creation(' + pair + ",'SyntheticMerchant',"
                                            "'test','fixture'," + literal(made['order']) + ');', role=WEB), 'ready')
        if pay:
            self.assertEqual(self.pay(made), 'confirmed')
        return made

    def online_promise(self):
        return self.db.scalar("SELECT appointment_system.settings_digest(appointment_system.booking_promise_route('asha','asha-first',"
                              "'online'));")

    def pay(self, made, *, status='captured', refunded=0, evidence=None):
        return self.db.scalar('SELECT appointment_system.observe_payment(' + ','.join(literal(value) for value in (
            made['context'], made['booking'], 'SyntheticMerchant', 'test', 'fixture', made['order'].replace('order', 'pay'),
            made['order'], evidence or (uuid4().hex * 2), status)) + ",60000,'INR'," + str(refunded) + ',true);', role=WEB)

    def paid_under_every_rule(self):
        for index, rule in enumerate(RULES):
            self.rule(rule)
            self.online('paid_' + rule['rule'], '10:00', 7 + index)
            self.online('paid_soon_' + rule['rule'], '11:15', 7 + index)

    def held_and_expired(self):
        self.online('held', '10:00', 11, pay=False)
        self.online('held_no_order', '11:15', 11, pay=False, order=False)
        # The visitor pays after the hold has ended (a payment that comes late).
        late = self.online('expired', '10:00', 12, pay=False)
        self.back(late['booking'], minutes=40)
        self.db.scalar('SELECT appointment_system.expire_holds();', role='abs_worker')
        self.assertEqual(self.state('expired'), 'expired')

    def back(self, booking, *args, minutes=0, **values):
        """A booking made `minutes` earlier (its hold with it); with a number of seconds, the code fixture's own `back`."""
        if args or not minutes:
            return super().back(booking, *args, **values)
        shift = "-interval '" + str(minutes) + " minutes'"
        self.db.sql('UPDATE appointment_system.bookings SET created_at=created_at' + shift + ',hold_expires_at=hold_expires_at' +
                    shift + ' WHERE id=' + literal(booking) + ';')

    def state(self, name):
        return self.db.scalar('SELECT state FROM appointment_system.bookings WHERE id=' +
                              literal(self.facts['bookings'][name]['booking']) + ';')

    def bring_near(self, name, hours):
        """The booking starts `hours` from now, or did so already (whole minutes, as every start is)."""
        made = self.facts['bookings'][name]
        start = "date_trunc('hour',clock_timestamp())+interval '" + str(hours) + " hours'"
        self.db.sql("SET session_replication_role=replica;UPDATE appointment_system.bookings SET ends_at=" + start +
                    '+(ends_at-starts_at),starts_at=' + start + ',original_starts_at=' + start + ',created_at=least(created_at,' + start +
                    "-interval '2 days'),hold_expires_at=CASE WHEN hold_expires_at IS NOT NULL THEN least(hold_expires_at," +
                    start + ') END WHERE id=' + literal(made['booking']) + ';'
                    'UPDATE appointment_system.slot_claims SET ends_at=' + start + '+(ends_at-starts_at),starts_at=' + start +
                    ' WHERE id=' + literal(made['claim']) + ';')

    def moved_and_cancelled(self):
        """Moved early and late, by the team; cancelled paid (a refund to send back) and paid directly (none)."""
        rows = self.facts['bookings']
        self.rule(RULES[2])
        self.online('moved_early', '10:00', 13)
        self.assertEqual(self.move(rows['moved_early'], '11:15', day=self.local_day(13))['code'], 'rescheduled')
        self.online('moved_late', '10:00', 14)
        self.bring_near('moved_late', 5)
        self.assertEqual(self.move(rows['moved_late'], '11:15', day=self.local_day(14))['code'], 'rescheduled')
        self.online('cancelled_paid', '10:00', 15)
        self.assertEqual(self.cancel(rows['cancelled_paid'])['code'], 'cancelled')
        self.assertEqual(self.db.scalar('SELECT count(*) FROM appointment_system.booking_refund_items WHERE booking_id=' +
                                        literal(rows['cancelled_paid']['booking']) + ';'), '1')
        self.meera('cancelled_direct', '10:00', 8, meeting='phone')
        self.assertEqual(self.cancel(rows['cancelled_direct'])['code'], 'cancelled')
        # One that has taken place, and one that starts in an hour or two.
        self.online('past', '10:00', 16)
        self.bring_near('past', -72)
        self.meera('today', '11:15', 8, meeting='google_meet', email='visitor@example.test')
        self.bring_near('today', 2)

    def money(self):
        """A refund seen by the payment provider, a payment nobody can match yet, a payment event still to read."""
        rows = self.facts['bookings']
        refunded = self.online('refunded', '10:00', 17)
        self.assertEqual(self.cancel(refunded)['code'], 'cancelled')
        self.pay(refunded, status='refunded', refunded=60000)
        self.db.sql('INSERT INTO appointment_system.payment_cases(id,booking_id,event_key,reason) VALUES(gen_random_uuid(),' +
                    literal(rows['paid_talk']['booking']) + ",'synthetic:one','payment_mismatch');")

    def enquiries_and_closures(self):
        request = InterestV3Fixture.request(self, interest(teacher_id='asha', offer_id='intro-course'))
        sent = self.db.value(InterestV3Fixture.statement(self, request), role=WEB)
        self.assertEqual(sent['code'], 'ok', sent)
        self.facts['enquiry'] = {'request': request['id'], 'receipt': request['receipt']}
        day = self.local_day(5)
        closed = self.leave('asha', self.at('10:00', day), self.at('12:00', day))
        self.assertEqual(closed['code'], 'closed', closed)

    # ---- jobs half done, and the installation ----

    def mid_flight(self):
        """The worker bound to this release, as its own `bind-worker` leaves it; then a message, an email and a calendar
        event each taken by it and not yet finished."""
        self.db.scalar('SELECT appointment_system.configure_worker_release(' + literal(RELEASE['content_digest']) + ');')
        taken = self.db.value("SELECT appointment_system.entry_claim_message_job('messages');")
        self.facts['message_job'] = taken
        self.facts['email_job'] = self.worker.claim_email_delivery()
        self.facts['calendar_job'] = self.worker.claim_google_delivery('calendar')
        for name in ('message_job', 'email_job', 'calendar_job'):
            self.assertIsNotNone(self.facts[name], name)

    def finish(self):
        """Every declared login registered, the team signed in; then the facts."""
        declared = self.db.value('SELECT specification FROM appointment_system.installation WHERE singleton;')
        for purpose, target in declared['database_targets'].items():
            if purpose not in ('migration', 'staff'):
                self.db.scalar('SELECT appointment_system.provision_login(' + literal(target['role']) + ',' + literal(purpose) + ');')
        self.db.scalar('SELECT appointment_system.plug_provision_identities();')
        # The owner's staff signed in through the control room (the team's own session is this fixture's).
        lease(self.db, role='client_staff', provider='asha')
        Path(os.environ['UPGRADE_FACTS']).write_text(json.dumps(self.facts))


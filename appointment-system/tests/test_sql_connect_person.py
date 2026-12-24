"""Connecting a person after installation (2.0.0-rc.3, migration 089): her notice address and her calendar address saved
together while booking is closed, by the owner's login alone, and `tools/setup.py connect-person` around it, which closes
booking, asks it back on, and can try everything and change nothing. The database is one this module installs as a new
website's is. Every person and address is invented; nothing is called."""
import json
import os
from pathlib import Path
import tempfile
import unittest

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from appointment_system import migrate
from appointment_system.configuration import PERSON_EMAILS, with_private_addresses
from appointment_system.settings import BusinessSettings, Installation
from tools import setup
from . import test_setup
from .fixtures import installation
from .format_3_twin import business_3
from .settings_v3_cases import provider

CASES = json.loads((Path(__file__).parent / 'fixtures' / 'ways-to-talk' / 'connect-person.json').read_text(encoding='utf-8'))['cases']
ASHA, NEW = 'asha@example.test', 'new@example.test'
REASON = 'Her calendar joins the website'
MAPS = ('resource_notifications', 'resource_calendars')
CONNECT = 'SELECT appointment_system.connect_person(%s,%s,%s,%s)'


def people():
    """A format 3 document with asha active, bina a draft and cara archived."""
    document = business_3()
    document['providers'] = [provider('asha'), provider('bina', status='draft', shown=False),
                             provider('cara', status='archived', shown=False)]
    for service in document['services']:
        service.pop('providers', None)
    return document


@unittest.skipUnless(os.environ.get('BOOKING_SQL_TEST_TARGET'), 'Owned isolated SQL target required.')
class Installed(unittest.TestCase):
    """One installed website for the class; every test starts from the same installation with booking closed."""

    @classmethod
    def setUpClass(cls):
        test_setup.SetupSQL.setUpClass.__func__(cls)
        with psycopg.connect(host=cls.socket, dbname='postgres', user='postgres', autocommit=True) as admin:
            admin.execute(sql.SQL('DROP DATABASE IF EXISTS {} WITH (FORCE)').format(sql.Identifier(test_setup.DATABASE)))
            admin.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(test_setup.DATABASE)))
        facts = installation()
        for target in facts['database_targets'].values():
            target['database'] = test_setup.DATABASE
        facts['database_targets']['migration'] = dict(facts['database_targets']['web'], role='postgres', pooling=False)
        cls.facts = facts
        with cls.connect() as connection:
            migrate.apply(connection)
            setup.initialize(connection, Installation.parse(facts), BusinessSettings.parse(people()))

    @classmethod
    def connect(cls):
        return psycopg.connect(host=cls.socket, dbname=test_setup.DATABASE, user='postgres', autocommit=True)

    def setUp(self):
        self.connection = self.connect()
        self.addCleanup(self.connection.close)
        self.store(self.facts)
        self.booking(False)

    def one(self, statement, values=()):
        return self.connection.execute(statement, values).fetchone()[0]

    def store(self, document):
        self.connection.execute('UPDATE appointment_system.installation SET specification=%s', (Jsonb(document),))

    def booking(self, on):
        self.connection.execute('UPDATE appointment_system.control_product_state SET enabled=%s,requested_enabled=%s', (on, on))

    def switches(self):
        return self.connection.execute('SELECT enabled,requested_enabled FROM appointment_system.control_product_state').fetchone()

    def saved(self):
        return self.one('SELECT specification FROM appointment_system.installation')

    def operations(self):
        return self.connection.execute('SELECT target_enabled,reason,actor_subject FROM appointment_system.control_operations '
                                       'ORDER BY expected_revision').fetchall()

    def everything(self):
        """What the step can write."""
        return (self.saved(), self.operations(), self.one('SELECT to_jsonb(s) FROM appointment_system.control_product_state s'),
                self.one('SELECT count(*) FROM appointment_system.control_publications'),
                self.one('SELECT count(*) FROM appointment_system.delivery_jobs'),
                self.one('SELECT to_jsonb(r) FROM appointment_system.public_read_state r'))

    def refused(self, state, message, values, connection=None):
        with self.assertRaises(psycopg.Error) as caught:
            (connection or self.connection).execute(CONNECT, values)
        self.assertEqual((caught.exception.sqlstate, caught.exception.diag.message_primary), (state, message))
        return caught.exception


class ConnectPersonSQL(Installed):
    def test_every_shared_case_gets_its_answer_and_both_addresses_or_neither(self):
        for case in CASES:
            with self.subTest(case['name']):
                start = self.facts | {name: value for name, value in case['saved'].items() if value}
                self.store(start)
                before = self.everything()
                values = (case['person'], case['notice'], case['calendar'], REASON)
                if case['answer'] in ('connected', 'unchanged'):
                    answer = self.one(CONNECT, values)
                    self.assertEqual(answer, {'status': case['answer'], 'profile_digest': self.one(
                        'SELECT appointment_system.settings_digest(specification) FROM appointment_system.installation')})
                    expected = {name: case['saved'][name] | {case['person']: case['calendar']} for name in MAPS}
                    self.assertEqual(self.saved(), start | expected)
                    # What the engine reads at its next start accepts it too.
                    self.assertEqual(Installation.parse(self.saved()).document, self.saved())
                else:
                    self.refused('P0422', case['answer'], values)
                if case['answer'] != 'connected':
                    self.assertEqual(self.everything(), before)

    def test_missing_values_and_reasons_are_refused(self):
        for values, message in (((None, ASHA, ASHA, REASON), 'person not in settings'), (('asha', None, ASHA, REASON), 'invalid address'),
                                (('asha', ASHA, None, REASON), 'invalid address'), (('asha', ASHA, ASHA, None), 'invalid reason'),
                                (('asha', ASHA, ASHA, ' four '), 'invalid reason'), (('asha', ASHA, ASHA, 'x' * 301), 'invalid reason'),
                                (('asha', ASHA, ASHA, 'two\nlines'), 'invalid reason')):
            with self.subTest(values=str(values)[:60]):
                self.refused('P0422', message, values)
        self.assertEqual(self.saved(), self.facts)

    def test_booking_must_be_closed_in_both_switches_even_for_a_repeat(self):
        for state in ('enabled=true,requested_enabled=true', 'enabled=false,requested_enabled=true', 'enabled=true,requested_enabled=false'):
            with self.subTest(state=state):
                self.connection.execute('UPDATE appointment_system.control_product_state SET ' + state)
                self.refused('P0409', 'booking must be closed', ('asha', ASHA, ASHA, REASON))
        self.booking(False)
        self.one(CONNECT, ('asha', ASHA, ASHA, REASON))
        self.booking(True)
        self.refused('P0409', 'booking must be closed', ('asha', ASHA, ASHA, REASON))

    def test_the_calendar_refused_at_the_end_takes_the_notice_address_back(self):
        # Another person's saved pair no longer agrees, so the map as a whole is refused after the notice was written.
        broken = self.facts | {'resource_notifications': {'bina': NEW}, 'resource_calendars': {'bina': 'bina@example.test'}}
        self.store(broken)
        before = self.everything()
        self.refused('P0422', 'calendar mappings must match existing resources and preserve saved owners', ('asha', ASHA, ASHA, REASON))
        self.assertEqual(self.everything(), before)

    def test_the_reason_is_kept_the_booking_stays_closed_and_the_read_says_nothing(self):
        count = len(self.operations())
        self.one(CONNECT, ('asha', ASHA, ASHA, '  ' + REASON + ' '))
        self.assertEqual(self.operations()[count:], [(False, REASON, 'operator')])
        self.assertEqual(self.switches(), (False, False))
        self.assertNotIn(ASHA, json.dumps(self.one('SELECT appointment_system.public_read_document()')))

    def test_only_the_owner_s_login_reaches_it(self):
        self.assertEqual(self.one("SELECT coalesce(array_agg(grantee::regrole::text),'{}') FROM pg_proc p,aclexplode(p.proacl) "
                                  "WHERE p.oid='appointment_system.connect_person(text,text,text,text)'::regprocedure AND grantee<>p.proowner"), [])
        setup.register(self.connection, Installation.parse(self.facts))
        for purpose, target in self.facts['database_targets'].items():
            if purpose == 'migration':
                continue
            with self.subTest(purpose=purpose), self.connect() as other:
                other.execute(sql.SQL('SET SESSION AUTHORIZATION {}').format(sql.Identifier(target['role'])))
                self.refused('42501', 'permission denied for function connect_person', ('asha', ASHA, ASHA, REASON), other)
        # A grant given by mistake still opens nothing.
        role = self.facts['database_targets']['web']['role']
        with self.connect() as other:
            other.execute('BEGIN')
            other.execute(sql.SQL('GRANT EXECUTE ON FUNCTION appointment_system.connect_person(text,text,text,text) TO {}').format(sql.Identifier(role)))
            other.execute(sql.SQL('SET SESSION AUTHORIZATION {}').format(sql.Identifier(role)))
            self.refused('42501', 'owner setup required', ('asha', ASHA, ASHA, REASON), other)
            other.execute('ROLLBACK')

    def test_an_owner_login_that_is_no_superuser_runs_the_whole_step(self):
        role = sql.Identifier('abs_setup_owner_login')
        with self.connect() as other:
            other.execute('BEGIN')
            other.execute(sql.SQL('CREATE ROLE {} LOGIN NOSUPERUSER').format(role))
            other.execute(sql.SQL('GRANT appointment_system_owner TO {}').format(role))
            other.execute(sql.SQL('SET SESSION AUTHORIZATION {}').format(role))
            other.execute('SELECT appointment_system.operator_booking_switch(gen_random_uuid(),false,%s)', (REASON,))
            self.assertEqual(other.execute(CONNECT, ('asha', ASHA, ASHA, REASON)).fetchone()[0]['status'], 'connected')
            other.execute('ROLLBACK')

    def test_without_an_installation_nothing_can_be_connected(self):
        with self.connect() as other:
            other.execute('BEGIN')
            other.execute("SET LOCAL session_replication_role='replica'")
            other.execute('DELETE FROM appointment_system.installation')
            self.refused('P0409', 'installation is missing', ('asha', ASHA, ASHA, REASON), other)
            other.execute('ROLLBACK')


class ConnectPersonTool(Installed):
    """The command's own work on the database, with the project file it rewrites."""

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / 'project.json'
        self.committed = json.loads(json.dumps(self.facts))
        del self.committed['owners']['agency_email']
        self.file.write_text(json.dumps(self.committed), encoding='utf-8')
        self.rings = []

    def run_step(self, person='asha', notice=ASHA, calendar=ASHA, *, document=None, **options):
        return setup.connect_person(self.connection, Installation.parse(document or self.facts), self.file, person, notice, calendar,
                                    ring=lambda: self.rings.append(1) or 'sent', **options)

    def values(self, **people):
        return {PERSON_EMAILS: json.dumps(people), 'BOOKING_TEAM_EMAIL': self.facts['owners']['agency_email']}

    def in_file(self):
        return json.loads(self.file.read_text(encoding='utf-8'))

    def code(self, code, *arguments, **options):
        with self.assertRaises(setup.SetupError) as caught:
            self.run_step(*arguments, **options)
        self.assertEqual(str(caught.exception), code)

    def test_booking_is_closed_the_person_connected_and_booking_asked_back_on(self):
        self.booking(True)
        count = len(self.operations())
        answer = self.run_step(reason=REASON)
        self.assertEqual(answer, {'status': 'connected', 'changed': True, 'booking': 'reopening', 'ring': 'sent',
                                  'project_file_written': True, 'follow': list(setup.PERSON_FOLLOW)})
        self.assertNotIn('@', json.dumps(answer))
        self.assertEqual(self.saved(), self.facts | {name: {'asha': ASHA} for name in MAPS})
        # The public file gets the word, and the website's loader makes the stored installation out of it again.
        self.assertEqual(self.in_file(), self.committed | {name: {'asha': PERSON_EMAILS} for name in MAPS})
        self.assertNotIn(ASHA, self.file.read_text(encoding='utf-8'))
        self.assertEqual(with_private_addresses(self.in_file(), self.values(asha=ASHA)), self.saved())
        self.assertEqual([row[:2] for row in self.operations()[count:]], [(False, REASON), (False, REASON), (True, REASON)])
        # Asked for: it opens once the worker has published it, as after every switch.
        self.assertEqual(self.switches(), (False, True))
        # Again, from the new project file: nothing is closed, written or rung.
        before = self.everything()
        self.assertEqual(self.run_step(document=self.saved()), {'status': 'unchanged', 'changed': False, 'booking': 'untouched',
                                                                'project_file_written': False, 'follow': list(setup.PERSON_FOLLOW)})
        self.assertEqual((self.everything(), len(self.rings)), (before, 1))

    def test_booking_that_was_closed_stays_closed(self):
        self.assertEqual(self.run_step()['booking'], 'untouched')
        self.assertEqual((self.switches(), self.rings), ((False, False), []))
        self.assertEqual(self.operations()[-1][:2], (False, setup.PERSON_REASON))

    def test_a_dry_run_checks_everything_and_changes_nothing(self):
        for on in (True, False):
            self.booking(on)
            before, file = self.everything(), self.file.read_bytes()
            self.assertEqual(self.run_step(dry_run=True), {'status': 'would_connect', 'changed': False, 'dry_run': True})
            self.assertEqual((self.everything(), self.file.read_bytes(), self.rings), (before, file, []))
        self.code('setup_person_unknown', 'dora', dry_run=True)
        self.run_step()
        self.assertEqual(self.run_step(dry_run=True), {'status': 'unchanged', 'changed': False, 'dry_run': True})

    def test_a_refusal_leaves_booking_open_and_everything_as_it_was(self):
        self.booking(True)
        self.store(self.facts | {'resource_notifications': {'bina': NEW}, 'resource_calendars': {'bina': NEW}})
        document, before, file = self.saved(), self.everything(), self.file.read_bytes()
        for code, arguments in (('setup_person_unknown', ('dora',)), ('setup_person_address_invalid', ('asha', 'no address', ASHA)),
                                ('setup_person_addresses_differ', ('asha', ASHA, NEW)), ('setup_person_address_taken', ('asha', NEW, NEW)),
                                ('setup_person_calendar_saved', ('bina', ASHA, ASHA))):
            with self.subTest(code=code):
                self.code(code, *arguments, document=document)
        for reason in ('four', 'x' * 301, 'two\nlines', 'a\x7fdelete'):
            self.code('setup_reason_invalid', reason=reason, document=document)
        self.assertEqual((self.everything(), self.file.read_bytes(), self.rings), (before, file, []))

    def held(self, until, *, epoch='c.activation_epoch', state='held', method='online'):
        """One invented booking whose time is held, straight into the table: only what the step looks at is real."""
        self.addCleanup(self.connection.execute, 'DELETE FROM appointment_system.bookings')
        with self.connection.transaction():
            self.connection.execute("SET LOCAL session_replication_role='replica'")
            self.connection.execute(
                'INSERT INTO appointment_system.bookings(id,request_id,context_id,state,service_id,policy_version,service_snapshot,amount_paise,'
                'currency,starts_at,ends_at,practice_timezone,full_name,phone,receipt_expires_at,created_at,hold_expires_at,payment_method,activation_epoch) '
                "SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),%s,'invented',repeat('a',64),'{}',50000,'INR',now()+interval '1 day',"
                "now()+interval '25 hours','Asia/Kolkata','Invented Name','+919000000001',now()+interval '2 days',now()-interval '1 hour',"
                "CASE WHEN %s='online' THEN clock_timestamp()+%s::interval END,%s," + epoch +
                ' FROM appointment_system.control_product_state c', (state, method, until, method))

    def test_while_somebody_pays_the_step_waits_and_changes_nothing(self):
        # Closing booking gives it a new activation, and a payment of the earlier one ends in the team's review (036).
        self.booking(True)
        self.held('9 minutes')
        before, file = self.everything(), self.file.read_bytes()
        for options in ({}, {'dry_run': True}):
            with self.subTest(options=options):
                self.code('setup_payment_under_way', **options)
        # What is wrong in the command itself is still said first.
        self.code('setup_person_unknown', 'dora')
        self.assertEqual((self.everything(), self.file.read_bytes(), self.rings), (before, file, []))
        # The time was given up after ten minutes: the same command goes through.
        self.connection.execute("UPDATE appointment_system.bookings SET hold_expires_at=clock_timestamp()-interval '1 second'")
        self.assertEqual(self.run_step()['booking'], 'reopening')

    def test_only_a_payment_the_step_would_spoil_holds_it_back(self):
        for name, on, hold in (('booking is closed: nobody can finish paying anyway', False, {'until': '9 minutes'}),
                               ('taken before an earlier press of the switch', True, {'until': '9 minutes', 'epoch': 'gen_random_uuid()'}),
                               ('already paid', True, {'until': '9 minutes', 'state': 'confirmed'}),
                               ('paid at the clinic', True, {'until': '9 minutes', 'state': 'confirmed', 'method': 'at_clinic'})):
            with self.subTest(name):
                self.store(self.facts)
                self.booking(on)
                self.connection.execute('DELETE FROM appointment_system.bookings')
                self.held(**hold)
                self.assertEqual(self.run_step(dry_run=True)['status'], 'would_connect')
        # A repeat closes nothing, so it need not wait.
        self.connection.execute('DELETE FROM appointment_system.bookings')
        self.run_step()
        self.booking(True)
        self.held('9 minutes')
        self.assertEqual(self.run_step(document=self.saved())['status'], 'unchanged')

    def test_the_database_s_own_refusal_takes_the_closing_back(self):
        self.booking(True)
        before = self.everything()
        for refusal, code in (("RAISE EXCEPTION USING ERRCODE='P0422',MESSAGE='too many people'", 'setup_person_limit'),
                              ("RAISE EXCEPTION USING ERRCODE='P0409',MESSAGE='something else'", 'setup_person_refused'),
                              # A database that saved something else than was asked is not believed.
                              ("RETURN '{}'::jsonb", 'setup_installation_mismatch')):
            with self.subTest(code=code):
                made = self.one("SELECT pg_get_functiondef('appointment_system.connect_person(text,text,text,text)'::regprocedure)")
                self.addCleanup(self.connection.execute, made)
                self.connection.execute('CREATE OR REPLACE FUNCTION appointment_system.connect_person(p_provider text,p_notice_email text,'
                                        'p_calendar_email text,p_reason text) RETURNS jsonb LANGUAGE plpgsql AS $f$BEGIN ' + refusal + '; END $f$')
                self.code(code)
                self.connection.execute(made)
                self.assertEqual(self.everything(), before)

    def test_a_run_whose_file_was_not_written_or_a_website_already_published_is_completed(self):
        self.run_step()
        self.file.write_text(json.dumps(self.committed), encoding='utf-8')
        again = self.run_step()  # the database has her, the project file does not yet
        self.assertEqual((again['status'], again['project_file_written']), ('unchanged', True))
        self.assertEqual(self.in_file()['resource_calendars'], {'asha': PERSON_EMAILS})
        published = self.saved()
        self.store(self.facts)  # and the other way round
        first = self.run_step(document=published)
        self.assertEqual((first['status'], first['project_file_written'], self.saved()), ('connected', False, published))

    def test_only_this_person_s_entries_of_the_file_change_and_an_address_makes_room_for_the_word(self):
        # asha is marked, bina has a plain notice address (an older file) and gets her calendar now.
        self.run_step()
        others = self.in_file()
        others['resource_notifications']['bina'] = NEW
        self.file.write_text(json.dumps(others), encoding='utf-8')
        self.store(self.saved() | {'resource_notifications': {'asha': ASHA, 'bina': NEW}})
        document = with_private_addresses(self.in_file(), self.values(asha=ASHA))
        self.assertEqual(document, self.saved())
        # A repeat for asha leaves bina's own entry as it is: it is another person's.
        self.assertIs(self.run_step(document=document)['project_file_written'], False)
        self.assertEqual(self.in_file()['resource_notifications'], {'asha': PERSON_EMAILS, 'bina': NEW})
        answer = self.run_step('bina', NEW, NEW, document=document)
        self.assertEqual((answer['status'], answer['project_file_written']), ('connected', True))
        self.assertEqual({name: self.in_file()[name] for name in MAPS}, {name: {'asha': PERSON_EMAILS, 'bina': PERSON_EMAILS} for name in MAPS})
        self.assertNotIn('@', json.dumps({name: self.in_file()[name] for name in MAPS}))
        self.assertEqual(with_private_addresses(self.in_file(), self.values(asha=ASHA, bina=NEW)), self.saved())

    def test_a_wrong_value_on_the_hosting_is_found_by_every_tool_that_connects(self):
        self.run_step()
        with self.assertRaisesRegex(setup.SetupError, 'setup_installation_mismatch'):
            setup.installed(self.connection, Installation.parse(with_private_addresses(self.in_file(), self.values(asha=NEW))))
        setup.installed(self.connection, Installation.parse(with_private_addresses(self.in_file(), self.values(asha=ASHA))))

    def test_another_difference_between_the_file_and_the_database_is_refused(self):
        for document in (self.facts | {'label': 'Another practice'}, self.facts | {'resource_notifications': {'bina': NEW}}):
            self.store(document)
            self.code('setup_installation_mismatch')
            self.assertEqual(self.saved(), document)


class StartingSettings(Installed):
    """RD-207: a new website asks for an email unless its settings file says otherwise; an installed one keeps its own."""

    def initialized(self, document):
        """The settings a fresh installation of this document saves, in a transaction taken back."""
        with self.connect() as other, other.transaction(force_rollback=True):
            other.execute('TRUNCATE appointment_system.installation,appointment_system.intake_settings,'
                          'appointment_system.booking_policies,appointment_system.control_product_state,'
                          'appointment_system.control_privacy_policy_approvals CASCADE')
            self.assertEqual(setup.initialize(other, Installation.parse(self.facts), BusinessSettings.parse(document))['status'], 'initialized')
            return other.execute('SELECT appointment_system.current_business()').fetchone()[0]

    def test_a_new_website_s_document_gains_it_only_when_it_does_not_say(self):
        silent = people()
        self.assertNotIn('email_required', silent)
        self.assertEqual(self.initialized(silent), silent | {'email_required': True})
        for said in (True, False):
            self.assertEqual(self.initialized(silent | {'email_required': said}), silent | {'email_required': said})

    def test_an_installed_website_keeps_its_own_setting(self):
        silent = people()
        with self.connect() as other, other.transaction(force_rollback=True):
            other.execute('UPDATE appointment_system.booking_policies SET specification=%s', (Jsonb(silent),))
            self.assertEqual(setup.initialize(other, Installation.parse(self.facts), BusinessSettings.parse(silent)),
                             {'status': 'existing', 'changed': False})
            migrate.apply(other)
            self.assertEqual(other.execute('SELECT appointment_system.current_business()').fetchone()[0], silent)


if __name__ == '__main__':
    unittest.main()

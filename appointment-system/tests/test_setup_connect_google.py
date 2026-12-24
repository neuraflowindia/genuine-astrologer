"""`tools/setup.py connect-google` (2.0.0-rc.3) on the command line, and how it reads the hosting's own value: with the
website's own parser, before any database is opened; one line of fixed words is printed, never an address, a client id or a
key. The work on a database is in `test_sql_connect_google`. All invented."""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest import mock

from appointment_system import configuration
from appointment_system.settings import BusinessSettings, Installation
from tools import setup
from .fixtures import installation
from .test_google_resources import DESKTOP, WEB
from .test_sql_connect_person import ASHA, NEW, people

SECRET = 'synthetic.client.secret'
GOOGLE = ('connect-google', '--person', 'asha')


def facts(**calendars):
    """The installation once these people are connected (`connect-person`), with the schema owner's login declared."""
    declared = installation()
    declared['database_targets']['migration'] = dict(declared['database_targets']['web'], role='synthetic_owner', pooling=False)
    return declared | {'resource_notifications': calendars, 'resource_calendars': calendars}


def value(*, clients=((WEB, 'web'), (DESKTOP, 'desktop')), **owners):
    """The hosting's value: these people's entries, on the first client, every client retained."""
    declared = installation()
    return {'version': 1, 'installation_id': declared['installation_id'], 'environment': declared['environment'],
            'purpose': 'google-resource-connections',
            'clients': [{'client_id': client, 'client_secret': SECRET, 'kind': kind} for client, kind in clients],
            'resources': {'calendar_' + person: {'owner_email': address, 'active_client': clients[0][0],
                                                 'retained_clients': [client for client, _ in clients]}
                          for person, address in owners.items()}}


def bound(test, declared):
    """The website's configuration for one test: what `load` leaves behind for this project file."""
    profile = configuration.Profile(Installation.parse(declared), BusinessSettings.parse(people()))
    patcher = mock.patch.object(configuration, '_profile', profile)
    patcher.start()
    test.addCleanup(patcher.stop)
    return profile


class Entry(unittest.TestCase):
    def setUp(self):
        self.declared = bound(self, facts(asha=ASHA, bina=NEW)).installation

    def code(self, raw, person='asha'):
        with self.assertRaises(setup.SetupError) as caught:
            setup.google_entry(raw if raw is None or isinstance(raw, str) else json.dumps(raw), self.declared, person)
        self.assertIsNone(caught.exception.__cause__)
        self.assertTrue(caught.exception.__suppress_context__ or caught.exception.__context__ is None)
        return str(caught.exception)

    def test_her_entry_is_the_website_s_own_reading_of_it(self):
        raw = json.dumps(value(asha=ASHA, bina=NEW))
        self.assertEqual(setup.google_entry(raw, self.declared, 'asha'),
                         {'owner_email': ASHA, 'active_client': WEB, 'retained_clients': [WEB, DESKTOP]})
        self.assertNotIn(SECRET, json.dumps(setup.google_entry(raw, self.declared, 'bina')))

    def test_a_person_without_a_saved_calendar_is_unknown(self):
        for person in ('cara', 'default', 'calendar_asha', ''):
            self.assertEqual(self.code(value(asha=ASHA), person), 'setup_google_person_unknown')

    def test_a_missing_value_entry_or_address_and_another_address_each_have_their_code(self):
        self.assertEqual(self.code(None), 'setup_google_connection_missing')
        self.assertEqual(self.code(''), 'setup_google_connection_missing')
        self.assertEqual(self.code(value(bina=NEW)), 'setup_google_entry_missing')
        for address in (None, ''):
            self.assertEqual(self.code(value(asha=address)), 'setup_google_address_missing')
        without = value(asha=ASHA)
        del without['resources']['calendar_asha']['owner_email']
        self.assertEqual(self.code(without), 'setup_google_address_missing')
        for address in (NEW, ASHA.upper(), ASHA + ' '):
            self.assertEqual(self.code(value(asha=address)), 'setup_google_address_differs')

    def test_a_value_the_website_itself_would_refuse_is_refused(self):
        entry = value(asha=ASHA)['resources']['calendar_asha']
        refused = [
            'no json', '[]', '{}', value() | {'resources': []}, value() | {'resources': {'calendar_asha': 'text'}},
            value(asha=ASHA) | {'installation_id': '00000000-0000-4000-8000-000000000001'},
            value(asha=ASHA) | {'environment': 'production'}, value(asha=ASHA) | {'purpose': 'google-login'},
            value(asha=ASHA) | {'version': 2}, value(asha=ASHA) | {'extra': 1}, value(asha=ASHA) | {'clients': []},
            # Another entry of the same value stops the whole of it on the website, so it does here.
            value(asha=ASHA, bina='other@example.test'), value(asha=ASHA, cara='cara@example.test'),
            value(asha=ASHA, clients=((DESKTOP, 'desktop'), (WEB, 'web'))),
            value(asha=ASHA, clients=(('no-client', 'web'),)),
            value() | {'resources': {'calendar_asha': entry | {'active_client': '555-unknown.apps.googleusercontent.com'}}},
            value() | {'resources': {'calendar_asha': entry | {'retained_clients': [WEB, WEB]}}},
            value() | {'resources': {'calendar_asha': entry | {'retained_clients': []}}},
            value() | {'resources': {'calendar_asha': entry | {'note': 'more'}}}]
        for raw in refused:
            with self.subTest(raw=str(raw)[:80]):
                self.assertEqual(self.code(raw), 'setup_google_connection_invalid')


class Command(unittest.TestCase):
    def setUp(self):
        self.profile = bound(self, facts(asha=ASHA))
        self.connection = mock.Mock()
        for target, replacement in (
                ('appointment_system.runtime.contained_release', mock.Mock(return_value=(Path('/synthetic/appointment-system'), 'c' * 64))),
                ('appointment_system.configuration.load', mock.Mock(return_value=self.profile))):
            patcher = mock.patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = mock.patch('tools.install.connections.migration_connection', return_value=nullcontext(self.connection))
        self.database = patcher.start()
        self.addCleanup(patcher.stop)

    def main(self, *arguments, raw=None):
        environment = {'BOOKING_MIGRATION_DATABASE_URL': 'synthetic-private-address'}
        if raw is not None:
            environment[setup.GOOGLE_VALUE] = json.dumps(raw)
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            code = setup.main(list(arguments), environment=environment)
        for private in ('@', 'synthetic-private-address', SECRET, WEB, DESKTOP):
            self.assertNotIn(private, out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue()

    def test_the_command_hands_over_her_entry_without_any_grant_key(self):
        for extra, dry in (((), False), (('--dry-run',), True)):
            with self.subTest(extra=extra), mock.patch.object(setup, 'connect_google', return_value={'status': 'connected'}) as step:
                code, out, err = self.main(*GOOGLE, *extra, raw=value(asha=ASHA))
                self.assertEqual((code, err), (0, ''))
                self.assertEqual(json.loads(out), {'project': self.profile.installation.project_id, 'action': 'connect-google', 'status': 'connected'})
                step.assert_called_once_with(self.connection, self.profile.installation, 'asha',
                                             {'owner_email': ASHA, 'active_client': WEB, 'retained_clients': [WEB, DESKTOP]}, dry_run=dry)

    def test_a_refused_value_opens_no_database(self):
        for raw, person, code in ((None, 'asha', 'setup_google_connection_missing'), (value(bina=NEW), 'asha', 'setup_google_entry_missing'),
                                  (value(asha=NEW), 'asha', 'setup_google_address_differs'), (value(asha=ASHA), 'bina', 'setup_google_person_unknown'),
                                  (value(asha=ASHA) | {'version': 2}, 'asha', 'setup_google_connection_invalid')):
            with self.subTest(code=code):
                self.assertEqual(self.main('connect-google', '--person', person, raw=raw),
                                 (1, '', json.dumps({'status': 'failed', 'code': code}) + '\n'))
        self.database.assert_not_called()

    def test_a_refusal_prints_its_code_alone(self):
        for error, code in ((setup.SetupError('setup_google_client_needed'), 'setup_google_client_needed'), (RuntimeError(ASHA + WEB), 'setup_failed')):
            with mock.patch.object(setup, 'connect_google', side_effect=error):
                self.assertEqual(self.main(*GOOGLE, raw=value(asha=ASHA)), (1, '', json.dumps({'status': 'failed', 'code': code}) + '\n'))

    def test_its_arguments_are_its_own(self):
        for arguments in (('connect-google',), (*GOOGLE, '--reason', 'Joins today'), (*GOOGLE, '--origin', 'https://example.com'),
                          (*GOOGLE, '--account', 'a', '--key', 'b'), ('bind-worker', '--person', 'asha')):
            with self.subTest(arguments=arguments), redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                setup.main(list(arguments), environment={})
            self.assertEqual(stopped.exception.code, 2)
        self.database.assert_not_called()


if __name__ == '__main__':
    unittest.main()

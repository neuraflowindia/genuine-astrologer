"""`tools/setup.py connect-person` (2.0.0-rc.3) on the command line, and its rules beside the database's: what it needs is
judged before any database is opened, one line of fixed words is printed, never an address. The work on a database is in
`test_sql_connect_person`. All invented."""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest import mock

from appointment_system.configuration import with_private_addresses
from appointment_system.settings import Installation
from tools import setup
from .fixtures import installation
from .test_sql_connect_person import ASHA, CASES, MAPS, people

DIGEST = 'c' * 64
GIVEN = dict(zip(setup.PERSON_VALUES, (ASHA, ASHA)))
PERSON = ('connect-person', '--person', 'asha')


class Rules(unittest.TestCase):
    def test_every_shared_case_gets_the_database_s_answer(self):
        for case in CASES:
            with self.subTest(case['name']):
                document = installation() | {name: value for name, value in case['saved'].items() if value}
                kept = json.loads(json.dumps(document))
                values = (document, people(), case['person'], case['notice'], case['calendar'])
                if case['answer'] in ('connected', 'unchanged'):
                    made = setup.person_connected(*values)
                    self.assertEqual(made, document | {name: case['saved'][name] | {case['person']: case['calendar']} for name in MAPS})
                    self.assertEqual(made == document, case['answer'] == 'unchanged')
                    self.assertEqual(Installation.parse(made).document, made)
                else:
                    with self.assertRaises(ValueError) as caught:
                        setup.person_connected(*values)
                    self.assertEqual(str(caught.exception), case['answer'])
                self.assertEqual(document, kept)

    def test_every_refusal_has_its_own_code(self):
        self.assertEqual({case['answer'] for case in CASES} - {'connected', 'unchanged'}, set(setup.PERSON_REFUSALS))
        self.assertEqual(len(set(setup.PERSON_REFUSALS.values())), len(setup.PERSON_REFUSALS))


class Command(unittest.TestCase):
    def setUp(self):
        facts = installation()
        facts['database_targets']['migration'] = dict(facts['database_targets']['web'], role='synthetic_owner', pooling=False)
        self.profile = SimpleNamespace(installation=Installation.parse(facts))
        self.connection = mock.Mock()
        for target, replacement in (
                ('appointment_system.runtime.contained_release', mock.Mock(return_value=(Path('/synthetic/appointment-system'), DIGEST))),
                ('appointment_system.configuration.load', mock.Mock(return_value=self.profile))):
            patcher = mock.patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = mock.patch('tools.install.connections.migration_connection', return_value=nullcontext(self.connection))
        self.database = patcher.start()
        self.addCleanup(patcher.stop)

    def main(self, *arguments, values=GIVEN):
        environment = {'BOOKING_MIGRATION_DATABASE_URL': 'synthetic-private-address', **values}
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            code = setup.main(list(arguments), environment=environment)
        self.assertNotIn('@', out.getvalue() + err.getvalue())
        self.assertNotIn('synthetic-private-address', out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue()

    def test_the_command_hands_over_the_two_values_and_rings_the_worker_only_when_asked(self):
        for extra, reason, dry in (((), setup.PERSON_REASON, False), (('--reason', 'Joins today', '--dry-run'), 'Joins today', True),
                                   (('--reason', ''), '', False)):
            with self.subTest(extra=extra), mock.patch.object(setup, 'connect_person', return_value={'status': 'connected'}) as step, \
                    mock.patch('tools.plug.ring', return_value='not_configured') as ring:
                code, out, err = self.main(*PERSON, *extra)
                self.assertEqual((code, err), (0, ''))
                self.assertEqual(json.loads(out), {'project': self.profile.installation.project_id, 'action': 'connect-person', 'status': 'connected'})
                (connection, declared, file, *given), options = step.call_args
                self.assertEqual((connection, declared, given), (self.connection, self.profile.installation, ['asha', ASHA, ASHA]))
                self.assertEqual(file, Path('/synthetic/appointment-settings/project.json'))
                self.assertEqual((options['reason'], options['dry_run']), (reason, dry))
                ring.assert_not_called()
                self.assertEqual(options['ring'](), 'not_configured')
                ring.assert_called_once()

    def test_a_missing_value_opens_no_database(self):
        for values in ({}, {setup.PERSON_VALUES[0]: ASHA}, {setup.PERSON_VALUES[1]: ASHA}, GIVEN | {setup.PERSON_VALUES[1]: ''}):
            with self.subTest(values=sorted(values)):
                self.assertEqual(self.main(*PERSON, values=values),
                                 (1, '', json.dumps({'status': 'failed', 'code': 'setup_person_address_missing'}) + '\n'))
        self.database.assert_not_called()

    def test_the_hosting_s_value_may_not_name_another_address_for_her(self):
        other = json.dumps({'asha': 'other@example.test'})
        with mock.patch.object(setup, 'connect_person', return_value={'status': 'connected'}) as step:
            self.assertEqual(self.main(*PERSON, values=GIVEN | {setup.PERSON_EMAILS: other}),
                             (1, '', json.dumps({'status': 'failed', 'code': 'setup_person_emails_differ'}) + '\n'))
            step.assert_not_called()
            for value in ('', json.dumps({'asha': ASHA}), json.dumps({'bina': 'other@example.test'})):
                self.assertEqual(self.main(*PERSON, values=GIVEN | {setup.PERSON_EMAILS: value})[0], 0)

    def test_a_marked_file_without_its_value_names_the_value_and_the_person(self):
        refusal = setup.PersonEmailsRefused('setup_person_emails_missing', 'The address of "asha" is required in BOOKING_PERSON_EMAILS.')
        with mock.patch('appointment_system.configuration.load', side_effect=refusal):
            for action in (('check',), PERSON):
                self.assertEqual(self.main(*action), (1, '', json.dumps(
                    {'status': 'failed', 'code': 'setup_person_emails_missing', 'message': str(refusal)}) + '\n'))
        self.database.assert_not_called()

    def test_what_is_left_puts_the_hosting_s_value_before_the_publication(self):
        hosting, secret, publish = (next(index for index, line in enumerate(setup.PERSON_FOLLOW) if words in line) for words in (
            "BOOKING_PERSON_EMAILS on the website's hosting, before", "BOOKING_PERSON_EMAILS as a secret of the website's repository",
            'commit it and publish the website again'))
        self.assertLess(max(hosting, secret), publish)

    def test_a_missing_value_is_named_and_opens_no_database(self):
        # Every step, `install-schema` first: "run it again in a minute" helps nobody who forgot a value.
        login = {'BOOKING_MIGRATION_DATABASE_URL': ''}
        for action in (('install-schema',), ('initialize',), ('check',), PERSON):
            with self.subTest(action=action[0]):
                self.assertEqual(self.main(*action, values=GIVEN | login), (1, '', json.dumps(
                    {'status': 'failed', 'code': 'setup_value_missing', 'value': 'BOOKING_MIGRATION_DATABASE_URL'}) + '\n'))
        self.assertEqual(self.main('change-address', '--origin', 'https://new.example.com'), (1, '', json.dumps(
            {'status': 'failed', 'code': 'setup_value_missing', 'value': 'BOOKING_MAINTENANCE_DATABASE_URL'}) + '\n'))
        # The project file names no team address and the value is not there: the loader's own refusal.
        document = {'owners': {'agency_name': 'Invented Team'}}
        with mock.patch('appointment_system.configuration.load', side_effect=lambda file: with_private_addresses(document, {})):
            self.assertEqual(self.main('install-schema'), (1, '', json.dumps(
                {'status': 'failed', 'code': 'setup_value_missing', 'value': 'BOOKING_TEAM_EMAIL'}) + '\n'))
        self.database.assert_not_called()

    def test_a_migration_that_fails_is_named_and_its_words_are_not(self):
        target = self.profile.installation.document['database_targets']['migration']
        self.connection.execute.return_value.fetchone.return_value = (target['database'], target['role'])
        for file, facts in (('088_cancelling.sql', {'file': '088_cancelling.sql'}), (None, {})):
            error = RuntimeError(ASHA)
            error.schema_file = file
            with self.subTest(file=file), mock.patch('appointment_system.migrate.apply', side_effect=error):
                self.assertEqual(self.main('install-schema'), (1, '', json.dumps({'status': 'failed', 'code': 'setup_failed'} | facts) + '\n'))

    def test_a_refusal_prints_its_code_and_no_address(self):
        with mock.patch.object(setup, 'connect_person', side_effect=setup.SetupError('setup_person_addresses_differ')):
            self.assertEqual(self.main(*PERSON), (1, '', json.dumps({'status': 'failed', 'code': 'setup_person_addresses_differ'}) + '\n'))
        with mock.patch.object(setup, 'connect_person', side_effect=RuntimeError(ASHA)):
            self.assertEqual(self.main(*PERSON), (1, '', json.dumps({'status': 'failed', 'code': 'setup_failed'}) + '\n'))

    def test_its_arguments_are_its_own(self):
        for arguments in (('connect-person',), ('check', '--person', 'asha'), ('check', '--dry-run'), ('initialize', '--reason', 'Joins today'),
                          (*PERSON, '--origin', 'https://example.com'), (*PERSON, '--account', 'a', '--key', 'b')):
            with self.subTest(arguments=arguments), redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                setup.main(list(arguments), environment={})
            self.assertEqual(stopped.exception.code, 2)
        self.database.assert_not_called()


if __name__ == '__main__':
    unittest.main()

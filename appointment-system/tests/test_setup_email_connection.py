"""`tools/setup.py connect-email` and `check` (2.0.0-rc.3): a new website's email sending account.

Before every email the database compares the website's account and key with one row (`mail_connection`,
`valid_mail_binding`); without it no email leaves and nothing says so, and no set-up step wrote it. `connect-email` writes
the first row from the hosting's own sending connection, only under the two labels the operator declares; `check` names
every set-up step a database still lacks. No provider is called; every account, label and key is invented.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest import mock
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from appointment_system import migrate
from appointment_system.email_configuration import connection as parsed
from appointment_system.resend_email import ResendSender
from appointment_system.settings import BusinessSettings, Installation
from tools import setup
from . import test_setup
from .fixtures import installation
from .format_3_twin import business_3
from .test_mail_contracts import document, payload

SECRETS = tuple(item['secret'] for item in document()['keys'])
LABELS = ('--account', 'synthetic-team', '--key', 'k2')
DIGEST = 'c' * 64


def hosting(**changes):
    return json.dumps({**document(), **changes})


def declared(**changes):
    return parsed(hosting(**changes))


class Declared(unittest.TestCase):
    """The hosting's value is read as the website reads it, and only under the declared labels."""

    def refused(self, code, raw, account='synthetic-team', key='k2'):
        with self.assertRaises(setup.SetupError) as caught:
            setup.declared_email(raw, account, key)
        self.assertEqual(str(caught.exception), code)
        self.assertIsNone(caught.exception.__cause__)

    def test_the_hosting_value_is_taken_only_under_both_declared_labels(self):
        found = setup.declared_email(hosting(), 'synthetic-team', 'k2')
        self.assertEqual((found.account_id, found.active_key_id), ('synthetic-team', 'k2'))
        self.refused('setup_email_account_differs', hosting(), account='another-team')
        # k1 is in the value, but the website sends with k2.
        self.refused('setup_email_key_differs', hosting(), key='k1')

    def test_a_missing_or_unusable_hosting_value_is_refused(self):
        for raw in (None, ''):
            self.refused('setup_email_connection_missing', raw)
        for raw in ('{', 'plain text', '[]', hosting(installation_id=str(uuid4())), hosting(environment='production'),
                    hosting(provider='other'), hosting(purpose='email-webhook'), hosting(keys=[]), hosting(active_key_id='k9')):
            with self.subTest(raw=raw[:60]):
                self.refused('setup_email_connection_invalid', raw)

    def test_a_label_that_is_no_label_or_is_the_key_itself_is_refused(self):
        for label in ('', 'two words', 'a' * 81, 'label\n', SECRETS[0]):
            with self.subTest(label=label[:12]):
                self.refused('setup_email_label_invalid', hosting(), account=label)
                self.refused('setup_email_label_invalid', hosting(), key=label)


class Command(unittest.TestCase):
    """The command line: judged before any database is opened, one line of fixed words, never a key."""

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

    def main(self, *arguments, email=None):
        environment = {'BOOKING_MIGRATION_DATABASE_URL': 'synthetic-private-address'}
        if email is not None:
            environment['BOOKING_EMAIL_CONNECTION'] = email
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            code = setup.main(list(arguments), environment=environment)
        for private in (*SECRETS, 'synthetic-private-address', 'synthetic-team'):
            self.assertNotIn(private, out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue()

    def test_connect_email_connects_what_the_hosting_and_the_operator_both_name(self):
        with mock.patch.object(setup, 'connect_email', return_value={'status': 'connected', 'changed': True}) as connect:
            code, out, err = self.main('connect-email', *LABELS, email=hosting())
        self.assertEqual((code, err), (0, ''))
        self.assertEqual(json.loads(out), {'project': self.profile.installation.project_id, 'action': 'connect-email',
                                           'status': 'connected', 'changed': True})
        connect.assert_called_once_with(self.connection, self.profile.installation, declared())

    def test_a_refusal_opens_no_database_and_prints_only_its_code(self):
        for code, labels, email in (
                ('setup_email_account_differs', ('--account', 'another-team', '--key', 'k2'), hosting()),
                ('setup_email_key_differs', ('--account', 'synthetic-team', '--key', 'k1'), hosting()),
                ('setup_email_label_invalid', ('--account', 'synthetic-team', '--key', SECRETS[1]), hosting()),
                ('setup_email_connection_missing', LABELS, None),
                ('setup_email_connection_invalid', LABELS, hosting(environment='production'))):
            with self.subTest(code=code):
                self.assertEqual(self.main('connect-email', *labels, email=email),
                                 (1, '', json.dumps({'status': 'failed', 'code': code}) + '\n'))
        self.database.assert_not_called()

    def test_both_labels_are_required_and_belong_to_connect_email_only(self):
        for arguments in (('connect-email',), ('connect-email', *LABELS[:2]), ('connect-email', *LABELS[2:]),
                          ('check', *LABELS), ('bind-worker', *LABELS[2:]), ('connect-email', *LABELS, '--origin', 'https://example.com')):
            with self.subTest(arguments=arguments), redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stopped:
                setup.main(list(arguments), environment={})
            self.assertEqual(stopped.exception.code, 2)
        self.database.assert_not_called()

    def test_check_answers_one_while_a_step_is_missing_and_zero_when_none_is(self):
        for missing, status, expected in ((['connect-email'], 'incomplete', 1), ([], 'complete', 0)):
            for email, judged in ((None, None), (hosting(), declared())):
                with self.subTest(status=status, email=email is not None), \
                        mock.patch.object(setup, 'check', return_value={'status': status, 'missing': missing}) as check:
                    code, out, err = self.main('check', email=email)
                    self.assertEqual((code, err), (expected, ''))
                    self.assertEqual(json.loads(out)['missing'], missing)
                    check.assert_called_once_with(self.connection, self.profile.installation, DIGEST, judged)
        self.database.reset_mock()
        self.assertEqual(self.main('check', email='{')[0], 1)
        self.database.assert_not_called()

    def test_check_needs_a_declared_migration_target(self):
        facts = installation()
        facts['database_targets'].pop('migration', None)
        with self.assertRaisesRegex(setup.SetupError, 'setup_target_invalid'):
            setup.check(self.connection, Installation.parse(facts), DIGEST)
        self.connection.transaction.assert_not_called()


@unittest.skipUnless(os.environ.get('BOOKING_SQL_TEST_TARGET'), 'Owned isolated SQL target required.')
class OnPostgres(unittest.TestCase):
    """Both commands on a database installed as a new website's is: the schema by `migrate.apply`, then each step."""

    @classmethod
    def setUpClass(cls):
        test_setup.SetupSQL.setUpClass.__func__(cls)

    def connect(self):
        return psycopg.connect(host=self.socket, dbname=test_setup.DATABASE, user='postgres', autocommit=True)

    def setUp(self):
        with psycopg.connect(host=self.socket, dbname='postgres', user='postgres', autocommit=True) as admin:
            admin.execute(sql.SQL('DROP DATABASE IF EXISTS {}').format(sql.Identifier(test_setup.DATABASE)))
            admin.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(test_setup.DATABASE)))
        self.connection = self.connect()
        self.addCleanup(self.connection.close)
        self.facts = installation()
        for target in self.facts['database_targets'].values():
            target['database'] = test_setup.DATABASE
        self.facts['database_targets']['migration'] = dict(self.facts['database_targets']['web'], role='postgres', pooling=False)
        self.installation = Installation.parse(self.facts)

    def initialized(self):
        migrate.apply(self.connection)
        setup.initialize(self.connection, self.installation, BusinessSettings.parse(business_3()))

    def missing(self, email=None):
        answer = setup.check(self.connection, self.installation, DIGEST, email)
        self.assertEqual(answer['status'], 'incomplete' if answer['missing'] else 'complete')
        return answer['missing']

    def row(self):
        return self.connection.execute('SELECT account_id,active_key_id,retained_keys,legacy_identities,daily_allowance,'
                                       'rolling_allowance FROM appointment_system.mail_connection').fetchall()

    def sent(self, job):
        """Whether the database lets the website's own first email leave (what `begin_scoped_mail` asks)."""
        sender = ResendSender.from_environment({'BOOKING_EMAIL_CONNECTION': hosting()})
        binding = sender.binding({'id': job}, payload(job))
        saved = {'id': job, 'mail_format': 'resend-v1', 'template_version': 1}
        return self.connection.execute('SELECT appointment_system.valid_mail_binding(%s,%s)',
                                       (Jsonb(binding), Jsonb(saved))).fetchone()[0]

    def test_a_new_website_s_first_email_leaves_only_after_connect_email(self):
        self.initialized()
        job = str(uuid4())
        self.assertIs(self.sent(job), False)
        self.assertEqual(setup.connect_email(self.connection, self.installation, declared()), {'status': 'connected', 'changed': True})
        self.assertIs(self.sent(job), True)
        # Labels, the past sender the value names and the allowance; no key.
        self.assertEqual(self.row(), [('synthetic-team', 'k2', ['k1', 'k2'], document()['legacy_identities'], 100, 3000)])
        self.assertFalse(any(secret in str(self.row()) for secret in SECRETS))
        # Again: the row is left alone, even one the team limited since.
        self.connection.execute('UPDATE appointment_system.mail_connection SET daily_allowance=20')
        self.assertEqual(setup.connect_email(self.connection, self.installation, declared()), {'status': 'connected', 'changed': False})
        self.assertEqual(self.row()[0][4], 20)

    def test_a_row_with_another_account_or_key_is_refused_and_kept(self):
        self.initialized()
        setup.connect_email(self.connection, self.installation, declared())
        before = self.row()
        for changes in ({'account_id': 'another-team'}, {'active_key_id': 'k1'}):
            with self.subTest(changes=changes), self.assertRaisesRegex(setup.SetupError, 'setup_email_saved_differs'):
                setup.connect_email(self.connection, self.installation, declared(**changes))
        self.assertEqual(self.row(), before)

    def test_two_at_once_write_one_row(self):
        self.initialized()

        def connect(_):
            with self.connect() as connection:
                return setup.connect_email(connection, self.installation, declared())['changed']
        with ThreadPoolExecutor(max_workers=2) as workers:
            self.assertCountEqual(list(workers.map(connect, (1, 2))), [True, False])
        self.assertEqual(len(self.row()), 1)

    def test_only_the_schema_owner_of_this_installation_may_connect_or_check(self):
        self.initialized()
        facts = json.loads(json.dumps(self.facts))
        facts['installation_id'] = '22222222-2222-4222-8222-222222222222'
        with self.connect() as other:
            other.execute(sql.SQL('SET SESSION AUTHORIZATION {}').format(sql.Identifier(self.facts['database_targets']['web']['role'])))
            for step in (lambda connection, item: setup.connect_email(connection, item, declared()),
                         lambda connection, item: setup.check(connection, item, DIGEST)):
                with self.assertRaisesRegex(setup.SetupError, 'setup_owner_required'):
                    step(other, self.installation)
                with self.assertRaisesRegex(setup.SetupError, 'setup_installation_mismatch'):
                    step(self.connection, Installation.parse(facts))
        self.assertEqual(self.row(), [])

    def test_check_names_each_step_until_it_is_done_and_connect_email_last(self):
        self.assertEqual(self.missing(), ['install-schema'])
        migrate.apply(self.connection)
        self.assertEqual(self.missing(), ['initialize'])
        self.initialized()
        self.assertEqual(self.missing(), ['register-logins', 'enroll-company', 'bind-worker', 'connect-email'])
        setup.register(self.connection, self.installation)
        self.assertEqual(self.missing(), ['enroll-company', 'bind-worker', 'connect-email'])
        setup.enroll(self.connection, self.installation)
        setup.bind_worker(self.connection, self.installation, DIGEST)
        self.assertEqual(self.missing(), ['connect-email'])
        setup.connect_email(self.connection, self.installation, declared())
        for email in (None, declared()):
            self.assertEqual(self.missing(email), [])

    def test_check_names_a_step_again_when_what_it_wrote_no_longer_fits(self):
        self.initialized()
        setup.register(self.connection, self.installation)
        setup.enroll(self.connection, self.installation)
        setup.bind_worker(self.connection, self.installation, 'd' * 64)  # another release's worker
        setup.connect_email(self.connection, self.installation, declared())
        self.connection.execute("UPDATE appointment_system.caller_logins SET enabled=false WHERE purpose='web'")
        self.assertEqual(self.missing(declared(account_id='another-team')), ['register-logins', 'bind-worker', 'connect-email'])
        self.assertEqual(self.missing(declared(active_key_id='k1')), ['register-logins', 'bind-worker', 'connect-email'])
        self.connection.execute("DELETE FROM appointment_system.control_company_identities WHERE subject='plug-client'")
        self.assertEqual(self.missing(), ['register-logins', 'enroll-company', 'bind-worker'])
        self.connection.execute("UPDATE appointment_system.schema_migrations SET sha256=repeat('0',64) WHERE version LIKE '001%'")
        self.assertEqual(self.missing(), ['install-schema'])

    def test_check_never_waits_for_the_set_up_locks_and_writes_nothing(self):
        self.initialized()
        with self.connect() as busy, busy.transaction():
            busy.execute('SELECT pg_advisory_xact_lock(83124,5),pg_advisory_xact_lock(83124,4)')
            self.assertEqual(self.missing()[-1], 'connect-email')
        with mock.patch.object(setup, 'missing_steps', side_effect=lambda connection, *_: connection.execute(
                'DELETE FROM appointment_system.schema_migrations')), self.assertRaises(psycopg.errors.ReadOnlySqlTransaction):
            setup.check(self.connection, self.installation, DIGEST)


if __name__ == '__main__':
    unittest.main()

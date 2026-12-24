"""A person's address leaves the committed project file (2.0.0-rc.3), as the team's did (RD-41, `test_team_email`).

A website's `appointment-settings/project.json` is public. In its two maps the word BOOKING_PERSON_EMAILS stands in place
of a person's address, and the one loader (`configuration.with_private_addresses`) puts the address back from the
protected value of that name before anything is parsed. Here: the loader's rules, every place that reads the file (the
website's start, the package's installer, the hosting copy, the worker's configuration, the monitor, the backup, the move
from 1.x), the workflows, and that none of them writes the address anywhere. All invented; nothing is called."""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

from appointment_system import configuration
from appointment_system.configuration import (PERSON_EMAILS, PersonEmailsRefused, person_emails, with_private_addresses,
                                              with_team_email)
from appointment_system.settings import Installation

from . import test_backup_trigger, test_host_source, test_monitor, test_worker_preparation_boundaries
from .fixtures import installation
from .format_3_twin import business_3

ROOT = Path(__file__).resolve().parents[1]
ASHA, BINA = 'asha.private@example.test', 'bina.private@example.test'
VALUE = json.dumps({'asha': ASHA, 'bina': BINA})
MAPS = ('resource_notifications', 'resource_calendars')


def marked(*, calendars=True, **others):
    """The installation with asha marked by the word, as `connect-person` leaves the committed file."""
    return installation() | {name: {'asha': PERSON_EMAILS} | others for name in (MAPS if calendars else MAPS[:1])}


def declared(address=ASHA, **options):
    return json.loads(json.dumps(marked(**options)).replace(PERSON_EMAILS, address))


class Loader(unittest.TestCase):
    def refused(self, code, document, value, *named):
        environment = {} if value is None else {PERSON_EMAILS: value}
        with self.assertRaises(PersonEmailsRefused) as caught:
            with_private_addresses(document, environment)
        message = str(caught.exception)
        self.assertEqual(caught.exception.code, code)
        self.assertNotIn('@', message)
        for word in (PERSON_EMAILS, *named):
            self.assertIn(word, message)
        # Nothing behind it either: a traceback would show it.
        self.assertTrue(caught.exception.__cause__ is None)

    def test_the_word_becomes_the_address_in_either_map_and_in_both(self):
        for calendars in (True, False):
            document = marked(calendars=calendars)
            kept = json.dumps(document)
            loaded = with_private_addresses(document, {PERSON_EMAILS: VALUE})
            self.assertEqual(loaded, declared(calendars=calendars))
            self.assertEqual(Installation.parse(loaded).document, loaded)
            self.assertEqual(json.dumps(document), kept)
        with mock.patch.dict('os.environ', {PERSON_EMAILS: VALUE}):
            self.assertEqual(with_private_addresses(marked()), declared())

    def test_one_function_supplies_the_team_s_and_the_people_s_and_the_older_name_is_the_same(self):
        self.assertIs(with_team_email, with_private_addresses)
        document = marked()
        del document['owners']['agency_email']
        environment = {PERSON_EMAILS: VALUE, 'BOOKING_TEAM_EMAIL': 'agency@example.test'}
        self.assertEqual(with_private_addresses(document, environment), declared())
        with self.assertRaisesRegex(ValueError, 'BOOKING_TEAM_EMAIL'):
            with_private_addresses(document, {PERSON_EMAILS: VALUE})

    def test_the_word_without_its_value_or_without_that_person_refuses_naming_both(self):
        for value in (None, '', '{}', json.dumps({'bina': BINA})):
            with self.subTest(value=value):
                self.refused('setup_person_emails_missing', marked(), value, 'asha')
        self.refused('setup_person_emails_missing', marked(calendars=False), None, 'asha')

    def test_a_value_that_is_not_such_an_object_refuses_whatever_the_file_holds(self):
        for value in (ASHA, '[]', 'null', '"asha"', '{"asha": 7}', '{"asha": null}', '{"asha": ["' + ASHA + '"]}', '{"asha": ',
                      '{"asha": "' + ASHA + '", "asha": "' + BINA + '"}'):
            for document in (marked(), installation()):
                with self.subTest(value=value):
                    self.refused('setup_person_emails_invalid', document, value)

    def test_an_address_the_website_could_not_use_refuses_only_for_a_marked_person(self):
        for wrong in ('Asha@example.test', 'no address', '', ' asha@example.test', PERSON_EMAILS):
            with self.subTest(wrong=wrong):
                self.refused('setup_person_emails_invalid', marked(), json.dumps({'asha': wrong}), 'asha')
                self.assertEqual(with_private_addresses(marked(), {PERSON_EMAILS: json.dumps({'asha': ASHA, 'cara': wrong})}), declared())

    def test_a_file_that_names_an_address_is_used_as_it_is_and_refuses_another_one(self):
        named = declared()
        for value in (None, '', '{}', VALUE, json.dumps({'asha': ASHA.upper()})):
            with self.subTest(value=value):
                self.assertIs(with_private_addresses(named, {PERSON_EMAILS: value}), named)
        self.refused('setup_person_emails_differ', named, json.dumps({'asha': BINA}), 'asha')
        self.refused('setup_person_emails_differ', installation() | {'resource_notifications': {'asha': 7}}, VALUE, 'asha')
        # One map moved and the other not: both must be the same person's one address.
        half = marked() | {'resource_notifications': {'asha': ASHA}}
        self.assertEqual(with_private_addresses(half, {PERSON_EMAILS: VALUE}), declared())
        self.refused('setup_person_emails_differ', half, json.dumps({'asha': BINA}), 'asha')

    def test_people_the_file_does_not_mark_change_nothing(self):
        plain = installation()
        for document in (plain, plain | {'resource_notifications': {'cara': 'cara@example.test'}}, plain | {name: {} for name in MAPS}):
            for value in (None, '', '{}', VALUE):
                self.assertIs(with_private_addresses(document, {PERSON_EMAILS: value}), document)

    def test_a_wrong_shape_is_left_to_the_parser_which_never_takes_the_word_itself(self):
        for wrong in ([], 'asha', None, 7):
            document = installation() | {'resource_notifications': wrong}
            self.assertIs(with_private_addresses(document, {PERSON_EMAILS: VALUE}), document)
        for document in (marked(), marked(calendars=False)):
            with self.assertRaises(ValueError):
                Installation.parse(document)

    def test_the_value_alone(self):
        self.assertEqual(person_emails({}), {})
        self.assertEqual(person_emails({PERSON_EMAILS: VALUE}), {'asha': ASHA, 'bina': BINA})
        with mock.patch.dict('os.environ', {PERSON_EMAILS: VALUE}):
            self.assertEqual(person_emails()['asha'], ASHA)


class WebsiteStart(unittest.TestCase):
    def test_the_website_reads_her_address_and_does_not_start_without_it(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'project.json'
            file.write_text(json.dumps(marked()))
            (Path(folder) / 'business-settings.json').write_text(json.dumps(business_3()))
            with mock.patch.object(configuration, '_profile', None):
                configuration.load(file, {PERSON_EMAILS: VALUE})
                self.assertEqual([configuration.installation()[name] for name in MAPS], [{'asha': ASHA}] * 2)
            with mock.patch.object(configuration, '_profile', None), self.assertRaises(PersonEmailsRefused):
                configuration.load(file, {})

    def test_the_host_s_log_names_the_kind_of_failure_and_no_address(self):
        from appointment_system import public_read
        with contextlib.redirect_stderr(io.StringIO()) as log, \
                mock.patch.object(public_read, 'hosted_release', return_value=(Path('/invented/appointment-system'), 'a' * 64)), \
                mock.patch.object(public_read, 'load', side_effect=lambda path: with_private_addresses(marked(), {PERSON_EMAILS: json.dumps({'bina': BINA})})):
            self.assertIs(public_read.create_public_read(Path('/invented/appointment-settings/project.json'), {}), public_read.unavailable)
        self.assertIn('PersonEmailsRefused', log.getvalue())
        self.assertNotIn('@', log.getvalue())


class Folder(unittest.TestCase):
    """What each reader makes from a website whose file marks her, searched for the address afterwards."""

    def nowhere(self, root):
        found = [str(path) for path in Path(root).rglob('*') if path.is_file() and ASHA.encode() in path.read_bytes()]
        self.assertEqual(found, [])

    def environment(self, value=VALUE):
        patcher = mock.patch.dict('os.environ', {} if value is None else {PERSON_EMAILS: value})
        patcher.start()
        self.addCleanup(patcher.stop)
        if value is None:
            os.environ.pop(PERSON_EMAILS, None)


class HostingCopy(Folder):
    save = test_host_source.HostingSource.save
    run_export = test_host_source.HostingSource.run_export

    def test_the_export_checks_the_value_and_copies_the_file_with_the_word(self):
        test_host_source.HostingSource.setUp(self)
        file = self.project / 'appointment-settings/project.json'
        file.write_text(json.dumps(marked()))
        self.environment(None)
        with self.assertRaises(PersonEmailsRefused):
            self.run_export()
        self.environment()
        report = self.run_export()
        self.assertEqual((Path(report['destination']) / 'appointment-settings/project.json').read_bytes(), file.read_bytes())
        self.nowhere(self.root)
        self.assertNotIn(ASHA, json.dumps(report))


class WorkerConfiguration(Folder):
    setup_worker = test_worker_preparation_boundaries.WorkerPreparationBoundaries.setup_worker
    run_install = test_worker_preparation_boundaries.WorkerPreparationBoundaries.run_install
    prepare = test_worker_preparation_boundaries.WorkerPreparationBoundaries.prepare

    def test_the_installer_and_the_worker_s_configuration_take_the_word_and_hold_no_address(self):
        from tools.install.package import PackageError
        test_worker_preparation_boundaries.WorkerPreparationBoundaries.setUp(self)
        file = self.target / 'appointment-settings/project.json'
        file.write_text(json.dumps(json.loads(file.read_text()) | {name: {'asha': PERSON_EMAILS} for name in MAPS}))
        self.environment(None)
        with self.assertRaisesRegex(PackageError, 'Valid project settings are required'):
            self.run_install()
        self.environment()
        self.setup_worker()
        self.assertEqual(self.prepare()['status'], 'prepared')
        self.assertNotIn(ASHA, self.config.read_text())
        self.nowhere(self.root)
        self.environment(None)
        with self.assertRaises(PersonEmailsRefused):
            self.prepare()


class Monitor(Folder):
    open = test_monitor.MonitorTests.open
    run_monitor = test_monitor.MonitorTests.run_monitor

    def test_the_monitor_s_files_are_made_from_the_marked_file(self):
        from tools.install import monitor
        with tempfile.TemporaryDirectory() as folder:
            project = Path(folder)
            (project / 'appointment-settings').mkdir()
            (project / 'appointment-settings/project.json').write_text(json.dumps(marked() | {'environment': 'production'}))
            workflows = project / 'appointment-system/deploy/workflows'
            workflows.mkdir(parents=True)
            (workflows / monitor.WORKFLOW).write_bytes((ROOT / 'deploy/workflows' / monitor.WORKFLOW).read_bytes())
            with mock.patch.object(monitor, 'git_root', return_value=project), mock.patch.object(monitor, 'locked'), \
                    mock.patch.object(monitor, 'verify', return_value={'content_digest': 'a' * 64}):
                self.environment(None)
                with self.assertRaises(PersonEmailsRefused):
                    monitor.prepare(project, expected_root=project, repository='ExampleOwner/Practice')
                self.environment()
                self.assertEqual(monitor.prepare(project, expected_root=project, repository='ExampleOwner/Practice')['status'], 'prepared')
            self.nowhere(project)

    def test_the_observer_needs_no_address_and_is_never_given_one(self):
        test_monitor.MonitorTests.setUp(self)
        (self.settings / 'project.json').write_text(json.dumps(marked() | {'environment': 'production'}))
        self.assertEqual(self.run_monitor()['status'], 'healthy')
        from tools.automation import monitor
        with self.assertRaisesRegex(monitor.MonitorError, 'private_authority'):
            self.run_monitor(self.env | {PERSON_EMAILS: VALUE})


class Backup(unittest.TestCase):
    def test_the_three_duties_take_the_value_and_an_unset_secret_changes_nothing(self):
        from tools.automation import backup
        for mode in backup.PRIVATE:
            source = {name: 'invented' for name in backup.COMMON | backup.PRIVATE[mode]}
            with mock.patch.object(backup, 'keyring', side_effect=[{'a': 1}, {'b': 2}] * 2), \
                    mock.patch.object(backup, 'unique_json', return_value={}):
                for value in (VALUE, ''):
                    self.assertEqual(backup.settings(source | {PERSON_EMAILS: value}, mode), ({'a': 1}, {'b': 2}))

    def test_the_backup_s_public_facts_load_the_marked_file(self):
        from appointment_system.backup.protocol import BackupError
        from tools.automation import backup
        with tempfile.TemporaryDirectory() as folder:
            settings = Path(folder).resolve() / 'appointment-settings'
            settings.mkdir()
            facts = marked()
            (settings / 'project.json').write_text(json.dumps(facts))
            (settings / 'business-settings.json').write_text(json.dumps(business_3()))
            (settings / 'backup.json').write_text(json.dumps({
                'version': 1, 'installation_id': facts['installation_id'], 'environment': 'test', 'folder': 'synthetic-folder',
                'folder_name': 'Synthetic backups', 'cron': '37 1 * * *',
                'retention': {'mode': 'recent', 'recent_copies': 3, 'daily_days': 0, 'monthly_months': 0}}))
            source = {'BOOKING_REPOSITORY': 'ExampleOwner/Practice'}
            with mock.patch.object(backup, 'ROOT', settings.parent / 'appointment-system'):
                with mock.patch.object(configuration, '_profile', None):
                    answer = backup.public_settings(settings / 'project.json', source | {PERSON_EMAILS: VALUE})
                self.assertNotIn(ASHA, json.dumps(answer))
                with mock.patch.object(configuration, '_profile', None), \
                        self.assertRaisesRegex(BackupError, '^backup_public_settings_invalid$'):
                    backup.public_settings(settings / 'project.json', source)


class Trigger(test_backup_trigger.BackupTriggerTests):
    """The trigger's own cases again, each with the value beside them; it is never printed or written on."""

    def setUp(self):
        super().setUp()
        self.environment[PERSON_EMAILS] = VALUE

    def test_it_is_neither_printed_nor_handed_on(self):
        text = self.run_trigger()
        self.assertNotIn('@', text + self.output.read_text())


class Workflows(unittest.TestCase):
    def test_every_step_that_loads_the_file_gets_the_value_as_a_secret_beside_the_team_s(self):
        for name, steps in (('appointment-background-monitor.yml', 0), ('appointment-backup-validation.yml', 3),
                            ('appointment-database-backup.yml', 2)):
            text = (ROOT / 'deploy/workflows' / name).read_text(encoding='utf-8')
            with self.subTest(name):
                pair = ('          BOOKING_TEAM_EMAIL: ${{ secrets.BOOKING_TEAM_EMAIL }}\n'
                        '          BOOKING_PERSON_EMAILS: ${{ secrets.BOOKING_PERSON_EMAILS }}\n')
                self.assertEqual(text.count(pair), steps)
                self.assertEqual(len(re.findall('BOOKING_PERSON_EMAILS', text)), steps * 2)
                self.assertEqual(text.count('BOOKING_TEAM_EMAIL:'), steps)


class MoveFrom1x(unittest.TestCase):
    def test_the_move_s_two_readers_take_the_value(self):
        from tools.install import move
        with tempfile.TemporaryDirectory() as folder:
            project = Path(folder)
            (project / 'appointment-settings').mkdir()
            (project / 'appointment-settings/project.json').write_text(json.dumps(marked()))
            self.assertEqual(move.declared_installation(project, {PERSON_EMAILS: VALUE}), declared())
            with self.assertRaisesRegex(move.MoveError, 'move_settings_invalid'):
                move.declared_installation(project, {})
            answer = SimpleNamespace(returncode=0, stdout='{}', stderr='')
            with mock.patch.object(subprocess, 'run', return_value=answer) as child:
                run = move.package_backup({PERSON_EMAILS: VALUE, 'BOOKING_DATABASE_URL': 'not handed on'})
                self.assertEqual(run(next(iter(move.RUNS)), project, project), {})
            given = child.call_args.kwargs['env']
            self.assertEqual(given[PERSON_EMAILS], VALUE)
            self.assertNotIn('BOOKING_DATABASE_URL', given)


if __name__ == '__main__':
    unittest.main()

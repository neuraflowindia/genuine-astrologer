"""Chunk 03 lane T4 (plan section 9, whole-file coverage): the install tools' refusals and command lines.

`tools/install/worker.py`: an impossible compatibility date, a migration history that is not a list, and the
command line (success prints the result; every refusal is one fixed sentence that names no file and no content, only a
protected value that is not there by its name).
(`tools/install/host.py`'s development-hosting rule left with D-116's relaxation in 2.0.0-rc.2; the value's refusal
there is proved in tests/test_sealed_line_development_hosting.py.)
"""
from contextlib import redirect_stdout
import hashlib
from io import StringIO
import json
import os
import runpy
import sys
import unittest
from unittest.mock import patch

from tools.install import package
from . import test_package as package_fixtures
from . import test_worker_install as worker_fixtures
from . import test_worker_preparation_boundaries as preparation


class WorkerFacts(unittest.TestCase):
    def setUp(self):
        self.fixture = worker_fixtures.WorkerConfiguration()
        self.fixture.setUp()

    def test_a_date_of_the_right_shape_that_does_not_exist_is_refused(self):
        for day in ('2026-02-30', '2026-13-01', '2026-00-10'):
            with self.subTest(day=day), self.assertRaisesRegex(package.PackageError, 'Invalid worker compatibility date'):
                self.fixture.build(self.fixture.previous | {'compatibility_date': day})
        self.assertEqual(self.fixture.build()['compatibility_date'], '2026-09-11')

    def test_a_history_that_is_not_a_list_is_refused(self):
        for history in ({}, 'tag', None, 1):
            with self.subTest(history=history), self.assertRaisesRegex(package.PackageError, 'migration history is required'):
                self.fixture.build(self.fixture.previous | {'migrations': history})


class WorkerCommand(unittest.TestCase):
    setUp = package_fixtures.PackageTests.setUp
    run_install = package_fixtures.PackageTests.run_install
    setup_worker = preparation.WorkerPreparationBoundaries.setup_worker

    def command(self, *args):
        output = StringIO()
        with patch.object(sys, 'argv', ['tools.install.worker', *map(str, args)]), redirect_stdout(output):
            runpy.run_module('tools.install.worker', run_name='__main__')
        return output.getvalue()

    def test_the_command_prepares_the_file_and_prints_the_result(self):
        config = self.setup_worker()
        digest = hashlib.sha256(config.read_bytes()).hexdigest()
        printed = json.loads(self.command(self.target, config, '--expected-root', self.target, '--expected-digest', digest))
        self.assertEqual(printed, {'release_digest': self.release['content_digest'], 'status': 'prepared',
                                   'worker': json.loads(config.read_text())['name']})
        self.assertEqual(json.loads(config.read_text())['main'], 'appointment-system/worker/index.mjs')

    def test_every_refusal_is_one_fixed_sentence_and_leaves_the_file(self):
        config = self.setup_worker()
        saved = config.read_bytes()
        for args in ((self.target, config, '--expected-root', self.target, '--expected-digest', 'a' * 64),
                     (self.target, self.root / 'missing.json', '--expected-root', self.target, '--expected-digest', 'a' * 64),
                     (self.root / 'not-a-project', config, '--expected-root', self.target, '--expected-digest', 'a' * 64)):
            with self.subTest(args=args), self.assertRaises(SystemExit) as caught:
                self.command(*args)
            self.assertEqual(str(caught.exception), 'Worker preparation refused. Review the owned project, queue and migration history.')
            self.assertEqual(config.read_bytes(), saved)

    def test_a_protected_value_that_is_not_there_is_named(self):
        """The review of 23 December 2026 (S7): the fixed sentence alone sent the operator to the queue."""
        config = self.setup_worker()
        path = self.target / 'appointment-settings/project.json'
        facts = json.loads(path.read_text())
        path.write_text(json.dumps(facts | {'owners': {'client_email': facts['owners']['client_email']}}))
        with patch.dict('os.environ'):
            os.environ.pop('BOOKING_TEAM_EMAIL', None)
            with self.assertRaises(SystemExit) as caught:
                self.command(self.target, config, '--expected-root', self.target, '--expected-digest',
                             hashlib.sha256(config.read_bytes()).hexdigest())
        self.assertEqual(str(caught.exception), 'Worker preparation refused. The team address (BOOKING_TEAM_EMAIL) is required.')


if __name__ == '__main__':
    unittest.main()

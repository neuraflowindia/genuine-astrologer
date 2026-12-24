"""The migration files as `migrate.apply` sends them: one text, so every file ends its own last statement, and a failing
statement is traced back to its file (2.0.0-rc.3). The name is all that is given; nothing of the statement or its values is.
The database part runs on one empty invented database."""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
import io
import os
import re
import unittest
from unittest import mock

import psycopg
from psycopg import sql

from appointment_system import migrate

DATABASE = 'abs_migrate_files_proof'
PRIVATE = 'synthetic-private-word'


def missing(*texts):
    return [(f'{number:03d}_invented.sql', text, 'a' * 64) for number, text in enumerate(texts, 1)]


class Files(unittest.TestCase):
    def test_every_file_ends_its_last_statement(self):
        for name, text, _ in migrate.migration_sources():
            with self.subTest(name):
                # The last line that is no comment and not empty: without its `;` the next file's first statement joins it.
                self.assertTrue(re.sub(r'(?m)^\s*--.*$', '', text).rstrip().endswith(';'))

    def test_a_place_in_the_joined_text_leads_to_its_file(self):
        files = missing('SELECT 1;', '-- हिन्दी\nSELECT 2;\n', 'S;')
        joined = '\n'.join(text for _, text, _ in files)
        for mark, name in (('SELECT 1', '001'), ('--', '002'), ('SELECT 2', '002'), ('S;', '003')):
            with self.subTest(mark):
                place = joined.rindex(mark) + 1 if mark == 'S;' else joined.index(mark) + 1
                self.assertEqual(migrate.failing_file(files, str(place)), name + '_invented.sql')
        self.assertEqual(migrate.failing_file(files, str(len(files[0][1]) + 1)), '001_invented.sql')
        for nowhere in (None, '', '0', str(len(joined) + 2)):
            with self.subTest(nowhere=nowhere):
                self.assertIsNone(migrate.failing_file(files, nowhere))

    def test_the_command_names_the_file_and_nothing_else(self):
        for name, words in (('002_invented.sql', 'Schema installation failed in 002_invented.sql. Verify'), (None, 'Schema installation failed. Verify')):
            error = psycopg.errors.SyntaxError(PRIVATE)
            if name:
                error.schema_file = name
            target = {'database_targets': {'migration': {'host': 'db.example.com'}}}
            with self.subTest(name), mock.patch('appointment_system.runtime.contained_release', return_value=(mock.MagicMock(), 'a' * 64)), \
                    mock.patch('appointment_system.configuration.load'), mock.patch('appointment_system.configuration.installation', return_value=target), \
                    mock.patch.object(migrate, 'checked_config', return_value={}), \
                    mock.patch.object(migrate.psycopg, 'connect', return_value=nullcontext(mock.Mock())), \
                    mock.patch.object(migrate, 'apply', side_effect=error), redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
                with self.assertRaises(SystemExit) as stopped:
                    migrate.main()
            self.assertTrue(str(stopped.exception).startswith(words))
            self.assertNotIn(PRIVATE, str(stopped.exception) + out.getvalue() + err.getvalue())


@unittest.skipUnless(os.environ.get('BOOKING_SQL_TEST_TARGET'), 'Owned isolated SQL target required.')
class OnADatabase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from tools.checks.sql_target import SQLTarget
        target = SQLTarget(os.environ['BOOKING_SQL_TEST_TARGET'])
        target.check_owned()
        cls.socket = target.native_socket()

    def admin(self, statement):
        with psycopg.connect(host=self.socket, dbname='postgres', user='postgres', autocommit=True) as admin:
            admin.execute(sql.SQL(statement).format(sql.Identifier(DATABASE)))

    def setUp(self):
        self.admin('DROP DATABASE IF EXISTS {} WITH (FORCE)')
        self.admin('CREATE DATABASE {}')
        self.addCleanup(self.admin, 'DROP DATABASE IF EXISTS {} WITH (FORCE)')
        self.connection = psycopg.connect(host=self.socket, dbname=DATABASE, user='postgres', autocommit=True)
        self.addCleanup(self.connection.close)

    def failure(self, *texts):
        with mock.patch.object(migrate, 'migration_sources', return_value=missing(*texts)), self.assertRaises(psycopg.Error) as caught:
            migrate.apply(self.connection)
        self.assertIsNone(self.connection.execute("SELECT to_regnamespace('appointment_system')").fetchone()[0])
        return caught.exception

    def test_the_database_s_own_place_names_the_file_and_nothing_stays(self):
        first = 'CREATE SCHEMA appointment_system;\n-- शब्द और words of more than one byte\n'
        table = 'CREATE TABLE appointment_system.invented(id int);\n'
        for wrong, kind in (('SELECT ' + 'missing_column FROM appointment_system.invented;', psycopg.errors.UndefinedColumn),
                            ('CREATE TABEL x();', psycopg.errors.SyntaxError)):
            with self.subTest(wrong):
                error = self.failure(first, table + '-- और\n' + wrong, 'SELECT 1;')
                self.assertIsInstance(error, kind)
                self.assertEqual(error.schema_file, '002_invented.sql')

    def test_a_statement_that_ran_and_then_failed_has_no_place(self):
        error = self.failure('CREATE SCHEMA appointment_system;', "DO $$BEGIN RAISE EXCEPTION 'invented'; END$$;")
        self.assertIsInstance(error, psycopg.errors.RaiseException)
        self.assertIsNone(error.schema_file)


if __name__ == '__main__':
    unittest.main()

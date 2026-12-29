"""One installed 2.x website upgraded in place to this release: its database made and filled by the earlier release's
own code, this release's own upgrade applied to it, and both releases' websites run before, between and after.

- The rows (`upgrade_2x_rows.py`) are made inside the earlier release's sealed folder, by its own tools, engine functions and
  fixtures: bookings of every way and route, held, expired, moved, cancelled, refunded, past and for someone else;
  codes, private links, enquiries, closures, saved settings under several cancelling rules, a message pack, the room's
  sessions, Google rows; a message, an email and a calendar event taken by the worker and not finished.
- The website (`upgrade_2x_site.py`) is either release's real application over that database.
- The upgrade is the operator's own: both releases installed in one project folder by the package's installer (`install`,
  then `upgrade`), and the installed copy's `tools/setup.py install-schema`, `bind-worker` and `check`.

The order it proves is the one of `docs/upgrade-2x.md`: the database first, with the earlier website still published
and booking on; then the website; then the worker; then the message pack and the new settings.

Runs only when asked: `BOOKING_UPGRADE_PROOF_TARGET` names one of `tools/checks/sql_target.py`'s targets (it is reset),
`BOOKING_UPGRADE_PROOF_EARLIER` the release the website has (one of `EARLIER_RELEASES`; 2.0.0-rc.2 when it is not set), whose
sealed folder sits beside this one, and `BOOKING_AGE_BINARY` the pinned age tool.
"""
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest

import psycopg
from psycopg import sql

from tools.checks.sql_target import IMAGES, SQLTarget, delegated_proof
from tools.install.package import build, inventory
from .test_move_interrupted_migration import SCHEMA

RELEASE = Path(__file__).resolve().parents[1]
# What this release adds to each: the last migration it had, whether the ways to talk, the refund rule and the
# customer's own cancelling (085-091, 2.0.0-rc.3) are new to it, and whether its own `bind-worker` takes a database that is
# further than itself (2.0.0-rc.3's refuses one, so the guide has a line for the way back).
EARLIER_RELEASES = {'2.0.0-rc.2': ('084_', True, True), '2.0.0-rc.3': ('091_', False, False), '2.0.0-rc.4': ('092_', False, True),
                    '2.0.0-rc.5': ('093_', False, True), '2.0.0-rc.6': ('093_', False, True)}
EARLIER = RELEASE.parent / os.environ.get('BOOKING_UPGRADE_PROOF_EARLIER', '2.0.0-rc.2')
TARGET = os.environ.get('BOOKING_UPGRADE_PROOF_TARGET')
AGE = os.environ.get('BOOKING_AGE_BINARY')
LAST_EARLIER, WAYS_ARE_NEW, BINDS_BACK = EARLIER_RELEASES[EARLIER.name]
MIGRATIONS = RELEASE / 'engine/appointment_system/migrations'
ADDED = sum(path.name > LAST_EARLIER + '~' for path in MIGRATIONS.glob('[0-9][0-9][0-9]_*.sql'))
# Whether the chats and calls in the calendar and the facts of each payment case (093, 2.0.0-rc.5) are new to it. To each of
# them 094 (2.0.0-rc.7: the business's own refunds, the notice of a contact message) is new. It changes no saved row of the
# business: `plug_actions` is the release's own list of what the room may ask, whose line for `payments.done` it changes.
CALENDAR_COPIES_ARE_NEW = LAST_EARLIER < '093_'
SCHEMA_CHANGE = {'schema_migrations', 'plug_actions'} if ADDED else set()
# The website's own limit on a lock (`connection.py`): a visitor who waits longer is told to try again.
WEBSITE_WAIT = 2.0
# The installed copy's `tools/setup.py <action>` as the operator runs it; only the network transport is replaced (the
# owned target's socket). `killed`: the process is killed once every file of the upgrade has run and before its commit.
SETUP = r'''
import importlib.util, os, signal, sys
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch
import psycopg
project, folder, action, killed = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4] == 'killed'
root = project / 'appointment-system'
sys.path[:0] = [str(root), str(root / 'engine')]
from appointment_system.configuration import load
load(project / 'appointment-settings/project.json')
from appointment_system.migrate import migration_sources
from tools.install import connections
last = migration_sources()[-1][1]

class Dying:
    def __init__(self, connection): self.connection = connection
    def __getattr__(self, name): return getattr(self.connection, name)
    def execute(self, statement, *arguments, **options):
        answer = self.connection.execute(statement, *arguments, **options)
        if isinstance(statement, str) and last in statement: os.kill(os.getpid(), signal.SIGKILL)
        return answer

@contextmanager
def owned(dsn, declared):
    with psycopg.connect(host=folder, dbname='postgres', user='postgres', autocommit=True) as connection:
        yield Dying(connection) if killed else connection
spec = importlib.util.spec_from_file_location('installed_setup', root / 'tools/setup.py')
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
with patch.object(connections, 'migration_connection', owned):
    raise SystemExit(module.main([action], {'BOOKING_MIGRATION_DATABASE_URL': 'synthetic-owned-socket'}))
'''
TABLES = ("SELECT coalesce(jsonb_object_agg(t,names),'{}') FROM (SELECT c.relname t,jsonb_agg(a.attname ORDER BY a.attnum) names FROM "
          'pg_class c JOIN pg_attribute a ON a.attrelid=c.oid WHERE c.relnamespace=\'appointment_system\'::regnamespace AND '
          "c.relkind IN ('r','p') AND NOT c.relispartition AND a.attnum>0 AND NOT a.attisdropped GROUP BY c.relname) s")
# What each of the three people of the room is told about this website: its release, and what it can do.
HELLO = {who + ' plug.hello' for who in ('master', 'owner', 'staff')}
# What 093 (2.0.0-rc.5) tells of every open payment case besides, in the two answers of the room that hold them: which
# payment it is about, what was paid with it and when, and what went back.
MONEY, CASES = {'payment_id', 'paid_paise', 'returned_paise', 'paid_at'}, {'master payments.list', 'master site.state'}
MOVE = "to_regprocedure('appointment_system.studio_appointment_reschedule(text,text,text,uuid,uuid,integer,text,timestamptz)')"


def far_away(folder, delay):
    """A socket folder whose database answers `delay` seconds later each way, as one in another country does."""
    here = tempfile.mkdtemp(prefix='abs-far-')
    listening = socket.socket(socket.AF_UNIX)
    listening.bind(here + '/.s.PGSQL.5432')
    listening.listen(4)

    def carry(source, target):
        parcels = queue.Queue()

        def deliver():
            while True:
                due, data = parcels.get()
                time.sleep(max(0, due - time.monotonic()))
                try:
                    if not data:
                        target.shutdown(socket.SHUT_WR)
                        return
                    target.sendall(data)
                except OSError:
                    return
        threading.Thread(target=deliver, daemon=True).start()
        data = True
        while data:
            try:
                data = source.recv(65536)
            except OSError:
                data = b''
            parcels.put((time.monotonic() + delay, data))

    def accept():
        while True:
            try:
                near, _ = listening.accept()
            except OSError:
                return
            database = socket.socket(socket.AF_UNIX)
            database.connect(folder + '/.s.PGSQL.5432')
            for pair in ((near, database), (database, near)):
                threading.Thread(target=carry, args=pair, daemon=True).start()
    threading.Thread(target=accept, daemon=True).start()
    return here, listening


class Visitors:
    """A website in use: people reading, booking times being read, requests counted and holds ended, without a pause,
    each with the website's own limit on a lock. `waits` holds every one's length, `refused` what the database said."""
    STEPS = (('appointment_system_public_read', 'SELECT appointment_system.public_read()'),
             ('appointment_system_web', "SELECT appointment_system.consume_request_limit('availability',"
              "encode(sha256(random()::text::bytea),'hex'))"),
             ('postgres', 'SELECT count(*) FROM appointment_system.bookings b JOIN appointment_system.slot_claims c ON c.booking_id=b.id'),
             ('abs_worker', 'SELECT appointment_system.expire_holds()'),
             ('postgres', 'UPDATE appointment_system.bookings SET full_name=full_name WHERE id=(SELECT min(id::text)::uuid FROM '
              'appointment_system.bookings)'))

    def __init__(self, folder):
        self.folder, self.waits, self.refused, self.stopping = folder, [], [], threading.Event()
        self.threads = [threading.Thread(target=self.visit, args=step) for step in self.STEPS]

    def visit(self, login, statement):
        while not self.stopping.is_set():
            started = time.monotonic()
            try:
                with psycopg.connect(host=self.folder, dbname='postgres', user=login) as connection:
                    connection.execute("SET LOCAL lock_timeout='2s'")
                    connection.execute(statement)
            except psycopg.Error as error:
                self.refused.append((login, type(error).__name__, str(error)[:200]))
            self.waits.append(time.monotonic() - started)
            time.sleep(0.02)

    def __enter__(self):
        for thread in self.threads:
            thread.start()
        time.sleep(0.3)
        return self

    def __exit__(self, *_):
        time.sleep(0.3)
        self.stopping.set()
        for thread in self.threads:
            thread.join()


@unittest.skipUnless(TARGET in IMAGES and AGE and EARLIER.is_dir(), 'A named proof target, the earlier release\'s sealed folder '
                     'beside this one and BOOKING_AGE_BINARY are required.')
class UpgradeFrom2x(unittest.TestCase):
    maxDiff = 20000

    # ---- the set-up: one database, kept at each stage under its own name ----

    @classmethod
    def setUpClass(cls):
        cls.db = SQLTarget(TARGET)
        cls.addClassCleanup(cls.db.stop)
        cls.home = Path(tempfile.mkdtemp(prefix='abs-upgrade-2x-'))
        cls.addClassCleanup(shutil.rmtree, cls.home, True)
        cls.facts = cls.home / 'facts.json'
        work = cls.home / 'work'
        work.mkdir()
        for name in ('upgrade_2x_rows.py', 'upgrade_2x_site.py'):
            shutil.copyfile(RELEASE / 'tests' / name, work / name)
        cls.environment = {name: value for name, value in os.environ.items()
                           if not name.startswith(('BOOKING_', 'PG', 'VERCEL', 'PYTHON', 'COVERAGE'))}
        cls.environment |= {'PYTHONDONTWRITEBYTECODE': '1', 'BOOKING_AGE_BINARY': AGE, 'BOOKING_SQL_TEST_TARGET': TARGET,
                            'UPGRADE_AGE': str(cls.home / 'age.json'), 'PYTHONPATH': os.pathsep.join(('.', 'engine', str(work)))}
        generator = str(Path(AGE).with_name('age-keygen'))
        key = subprocess.run([generator], capture_output=True, text=True, check=True, timeout=10).stdout
        (cls.home / 'age.json').write_text(json.dumps({'identity': key, 'recipient': subprocess.run(
            [generator, '-y'], input=key, capture_output=True, text=True, check=True, timeout=10).stdout.strip()}))
        cls.child(EARLIER, '-m', 'tools.checks.sql_target', TARGET, '--reset', '--native-socket')
        cls.child(EARLIER, '-W', 'ignore', '-m', 'unittest', 'upgrade_2x_rows', UPGRADE_FACTS=str(cls.facts))
        cls.folder = cls.db.native_socket()
        cls.install_both()
        cls.site(EARLIER, 'visitors')
        # Work that waits counts as late five minutes after it is due, which would come between two readings here: what
        # is due by the end of this test is late from the start instead (`half_way` gives the taken jobs their time back).
        for table in ('delivery_jobs', 'enquiry_delivery_jobs'):
            cls.db.sql('UPDATE appointment_system.' + table + " SET next_attempt_at=least(next_attempt_at,clock_timestamp())-interval "
                       "'10 minutes',lease_expires_at=lease_expires_at-interval '10 minutes' WHERE "
                       "state IN ('pending','processing') AND next_attempt_at<=clock_timestamp()+interval '1 hour';")
        cls.columns = cls.db.value(TABLES + ';')
        cls.schema, cls.checksums, cls.rows = cls.catalogue(), cls.applied(), cls.digests()
        cls.keep('earlier')
        cls.kept_answers = {}
        cls.upgrade_output = cls.setup('install-schema')
        cls.keep('upgraded')
        cls.bind_output = cls.setup('bind-worker')
        cls.keep('bound')

    @classmethod
    def child(cls, folder, *arguments, **environment):
        """One process of either release's own folder, awaited; it must succeed."""
        with delegated_proof(TARGET):
            result = subprocess.run([sys.executable, *arguments], cwd=folder, env=cls.environment | environment, text=True,
                                    capture_output=True, timeout=560)
        if result.returncode:
            raise AssertionError(' '.join(arguments[:4]) + ': ' + (result.stdout + result.stderr)[-3000:])
        return result.stdout

    @classmethod
    def site(cls, folder, command, **environment):
        """A command of the website's own process (`upgrade_2x_site.py`); this release's is the installed copy's release."""
        answer = cls.home / 'answer.json'
        if folder == RELEASE:
            environment['UPGRADE_DIGEST'] = cls.digest
        cls.child(folder, '-W', 'ignore', '-m', 'upgrade_2x_site', command, str(cls.facts), str(answer), **environment)
        return json.loads(answer.read_text())

    @classmethod
    def install_both(cls):
        """The website's project folder: the earlier release installed by its own installer, then upgraded by this one's."""
        project = cls.home / 'project'
        settings = project / 'appointment-settings'
        settings.mkdir(parents=True)
        subprocess.run(['git', 'init', '-q', str(project)], check=True)
        installation = cls.db.value('SELECT specification FROM appointment_system.installation;')
        (settings / 'project.json').write_text(json.dumps(installation))
        (settings / 'business-settings.json').write_text(json.dumps(cls.db.value(
            'SELECT p.specification FROM appointment_system.booking_policies p JOIN appointment_system.intake_settings i ON '
            'i.policy_version=p.version;')))
        source = cls.home / 'source'
        for name in inventory(RELEASE):
            (source / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(RELEASE / name, source / name)
        cls.digest = build(source, release='2.0.0-rc.7', test_copy=True)['content_digest']
        cls.earlier_digest = json.loads((EARLIER / 'release.json').read_text())['content_digest']
        cls.project, cls.installed = project, []
        for release, action in ((EARLIER, 'install'), (source, 'upgrade')):
            cls.installed.append(json.loads(cls.child(release, '-m', 'tools.install.package', action, str(release), '--target', str(project),
                                                      '--expected-root', str(project), '--installation-id',
                                                      installation['installation_id'], '--project-id', installation['project_id'])))
            if action == 'install':
                # The website's own background workflows, as the earlier release wrote them.
                cls.child(EARLIER, '-m', 'tools.automation.production', str(project), '--expected-root', str(project))
                cls.earlier_project = cls.home / 'earlier-project'
                shutil.copytree(project, cls.earlier_project)

    @classmethod
    def setup(cls, action, *, code=0, folder=None, killed=False, project=None):
        """The installed copy's own set-up command; its exit code must be `code`. Its answer (one line), or its refusal."""
        environment = {name: value for name, value in cls.environment.items()
                       if not name.startswith(('BOOKING_', 'UPGRADE_', 'PYTHONPATH'))}
        project = project or cls.project
        result = subprocess.run([sys.executable, '-c', SETUP, str(project), folder or cls.folder, action, 'killed' if killed else 'whole'],
                                cwd=project, env=environment, text=True, capture_output=True, timeout=120)
        if result.returncode != code:
            raise AssertionError(action + ' ended with ' + str(result.returncode) + ': ' + (result.stdout + result.stderr)[-3000:])
        return json.loads(result.stdout) if result.stdout.strip() else result.stderr

    @classmethod
    def copy(cls, source, name):
        with psycopg.connect(host=cls.folder, dbname='template1', user='postgres', autocommit=True) as admin:
            admin.execute('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=ANY(%s)', ([source, name],))
            admin.execute(sql.SQL('DROP DATABASE IF EXISTS {}').format(sql.Identifier(name)))
            admin.execute(sql.SQL('CREATE DATABASE {} TEMPLATE {}').format(sql.Identifier(name), sql.Identifier(source)))

    @classmethod
    def keep(cls, stage):
        cls.copy('postgres', stage)

    @classmethod
    def back_to(cls, stage):
        cls.copy(stage, 'postgres')

    @classmethod
    def catalogue(cls):
        return cls.db.value(SCHEMA)

    @classmethod
    def applied(cls):
        return cls.db.value('SELECT jsonb_object_agg(version,sha256) FROM appointment_system.schema_migrations;')

    @classmethod
    def digests(cls):
        """Every table's count and digest, over the columns the earlier release had."""
        found = {}
        with psycopg.connect(host=cls.folder, dbname='postgres', user='postgres') as connection:
            for table, columns in sorted(cls.columns.items()):
                row = sql.SQL('ROW({})::text').format(sql.SQL(',').join(map(sql.Identifier, columns)))
                found[table] = connection.execute(sql.SQL(
                    "SELECT count(*),md5(coalesce(string_agg(r,'|' ORDER BY r),'')) FROM (SELECT {} r FROM appointment_system.{}) t").format(
                        row, sql.Identifier(table))).fetchone()
        return found

    def changed(self):
        """The tables whose earlier rows are no longer what they were."""
        now = self.digests()
        return {table for table in now if now[table] != self.rows[table]}

    @classmethod
    def answers(cls, folder, stage, *, again=False):
        """Every stored answer of a release's website on one stage of the database: `{path: value}`, and the paths that
        are the time of the reading."""
        if again or (folder, stage) not in cls.kept_answers:
            cls.back_to(stage)
            read = cls.site(folder, 'answers')
            cls.kept_answers[folder, stage] = ({tuple(path): value for path, value in read['answers']},
                                               {tuple(path) for path in read['moving']})
        return cls.kept_answers[folder, stage]

    def unlike(self, folder, stage):
        """What a website answers otherwise on a stage than the earlier one did on its own database: the names of the
        answers. Minutes pass between two readings, and a hold may end or a time go by in them; so when anything
        differs both are read again, one right after the other, and only what differs both times counts."""
        found = None
        for again in (False, True):
            (one, moving), (two, moving_too) = (self.answers(EARLIER, 'earlier', again=again), self.answers(folder, stage, again=again))
            self.assertGreater(len(one), 20000)
            # The room's own key, met for the first time by each process, is noted when it is used.
            differing = {path[0] for path in one.keys() | two.keys() if one.get(path, ...) != two.get(path, ...)
                         and path not in moving | moving_too and path[:2] != ('plug state', 'seen_kids')
                         and not (path[0] in CASES and path[-1] in MONEY and path not in one)}
            found = differing if found is None else found & differing
            if found <= HELLO:
                break
        return found

    def every_case_tells_its_money(self, folder):
        """The four facts that `unlike` lets pass stand in each open payment case, and are new nowhere else."""
        told = self.answers(folder, 'upgraded')[0]
        new = told.keys() - self.answers(EARLIER, 'earlier')[0].keys()
        cases = {path[:-1] for path in told if path[0] in CASES and path[-1] == 'case_id'}
        self.assertEqual({path[0] for path in cases}, CASES)
        self.assertEqual({path for path in new if path[0] in CASES},
                         {case + (name,) for case in cases for name in MONEY} if CALENDAR_COPIES_ARE_NEW else set())

    def delivery_jobs(self):
        """Every row by its id."""
        return {row['id']: row for row in self.db.value('SELECT jsonb_agg(to_jsonb(d)) FROM appointment_system.delivery_jobs d;')}

    # ---- the upgrade itself ----

    def test_the_installed_package_is_replaced_and_the_earlier_one_kept(self):
        first, second = self.installed
        self.assertEqual((first['status'], first['release_digest'], first['rollback']), ('installed', self.earlier_digest, None))
        self.assertEqual((second['status'], second['release_digest']), ('installed', self.digest))
        kept = self.project / second['rollback']
        self.assertTrue(kept.name.startswith(self.earlier_digest))
        self.assertEqual(json.loads((kept / 'release.json').read_text())['content_digest'], self.earlier_digest)
        # The review of 23 December 2026 (S8): the website's workflows come along, those changed since (2.0.0-rc.3 did).
        self.assertEqual(second['workflows'], {'written': ['appointment-backup-validation.yml', 'appointment-database-backup.yml']
                                               if WAYS_ARE_NEW else [], 'kept': []})
        for template in (self.project / 'appointment-system/deploy/workflows').iterdir():
            self.assertEqual((self.project / '.github/workflows' / template.name).read_bytes(), template.read_bytes())

    def test_install_schema_adds_this_releases_files_and_changes_no_row(self):
        self.assertEqual(self.upgrade_output['status'], 'schema_verified')
        self.assertTrue(max(self.checksums).startswith(LAST_EARLIER))
        self.back_to('upgraded')
        files = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in
                 MIGRATIONS.glob('[0-9][0-9][0-9]_*.sql')}
        self.assertEqual(self.applied(), files)
        self.assertEqual({name: files[name] for name in self.checksums}, self.checksums)
        self.assertEqual(self.changed(), SCHEMA_CHANGE)
        for table in ('bookings', 'slot_claims', 'payment_orders', 'delivery_jobs', 'message_jobs', 'booking_refund_items', 'booking_policies',
                      'message_packs', 'phone_code_grants', 'enquiries', 'resource_closure_actions', 'staff_appointment_actions',
                      'google_resources', 'google_resource_grants', 'control_company_sessions', 'provider_profiles', 'payment_cases'):
            self.assertGreater(self.rows[table][0], 0, table)

    def test_bind_worker_changes_only_the_workers_release(self):
        """And gives the coming calls the entry in her calendar that 093 brings; no work of before is touched."""
        self.assertEqual({name: self.bind_output[name] for name in ('status', 'before', 'changed', 'release_digest')},
                         {'status': 'bound', 'before': 'other', 'changed': True, 'release_digest': self.digest})
        self.back_to('upgraded')
        before = self.delivery_jobs()
        self.back_to('bound')
        self.assertEqual(self.changed(), SCHEMA_CHANGE | {'worker_release'} | ({'delivery_jobs'} if CALENDAR_COPIES_ARE_NEW else set()))
        after = self.delivery_jobs()
        self.assertEqual({job: after.get(job) for job in before}, before)
        calls = self.db.value("SELECT jsonb_agg(id) FROM appointment_system.bookings WHERE state='confirmed' AND starts_at>clock_timestamp() "
                              "AND resource_id='meera' AND service_snapshot->>'meeting'='phone';")
        self.assertGreater(len(calls), 1)
        self.assertEqual(sorted((job['booking_id'], job['kind'], job['recipient_role'], job['state'], job['attempts'])
                                for name, job in after.items() if name not in before),
                         sorted((booking, 'booking_calendar', 'calendar', 'pending', 0) for booking in calls)
                         if CALENDAR_COPIES_ARE_NEW else [])

    def test_the_check_names_each_step_until_it_is_done_and_a_second_run_changes_nothing(self):
        for stage, missing in (('earlier', ['install-schema'] if ADDED else ['bind-worker']), ('upgraded', ['bind-worker']), ('bound', [])):
            self.back_to(stage)
            before = self.digests()
            self.assertEqual(self.setup('check', code=int(bool(missing)))['missing'], missing)
            self.assertEqual(self.digests(), before)
        schema = self.catalogue()
        self.setup('install-schema')
        self.assertIs(self.setup('bind-worker')['changed'], False)
        self.assertEqual((self.digests(), self.catalogue()), (before, schema))

    def test_a_website_in_use_waits_less_than_its_limit_and_nobody_is_refused(self):
        """Near the database, and a fifth of a second away from it."""
        for delay in (0, 0.1):
            with self.subTest(delay=delay):
                self.back_to('earlier')
                folder = self.folder
                if delay:
                    folder, listening = far_away(self.folder, delay)
                    self.addCleanup(shutil.rmtree, folder, True)
                    self.addCleanup(listening.close)
                with Visitors(self.folder) as visitors:
                    self.setup('install-schema', folder=folder)
                self.assertEqual(visitors.refused, [])
                self.assertGreater(len(visitors.waits), 50)
                self.assertLess(max(visitors.waits), WEBSITE_WAIT)
                self.assertEqual(len(self.applied()), len(self.checksums) + ADDED)

    def test_an_upgrade_killed_before_its_commit_leaves_the_earlier_database_and_can_be_repeated(self):
        if not ADDED:
            self.skipTest('No file to apply: `test_install_schema_adds_this_releases_files_and_changes_no_row` shows nothing changes.')
        self.back_to('earlier')
        self.setup('install-schema', code=-signal.SIGKILL, killed=True)
        for _ in range(50):  # the database ends the transaction once it notices the lost connection
            if self.db.scalar("SELECT count(*) FROM pg_locks WHERE locktype='advisory';") == '0':
                break
            time.sleep(0.1)
        self.assertEqual((self.applied(), self.catalogue(), self.digests()), (self.checksums, self.schema, self.rows))
        self.setup('install-schema')
        self.assertEqual(self.changed(), SCHEMA_CHANGE)
        repeated = self.catalogue()
        self.back_to('upgraded')
        self.assertEqual(repeated, self.catalogue())

    def test_a_long_reader_stops_the_upgrade_cleanly(self):
        """The nightly copy, for example, holds every table while it reads. What comes after 2.0.0-rc.3 waits for a reader of
        the room's notes only (093), and what comes after 2.0.0-rc.5 for a reader of the enquiries' emails only (094)."""
        self.back_to('earlier')
        with psycopg.connect(host=self.folder, dbname='postgres', user='postgres') as reader:
            reader.execute('SELECT count(*) FROM appointment_system.bookings' if WAYS_ARE_NEW else
                           'SELECT count(*) FROM appointment_system.staff_reviews' if CALENDAR_COPIES_ARE_NEW else
                           'SELECT count(*) FROM appointment_system.enquiry_delivery_jobs')
            if not ADDED:
                # Nothing to add, so nothing waits for the reader.
                self.assertEqual(self.setup('install-schema')['status'], 'schema_verified')
                self.assertEqual((self.applied(), self.catalogue(), self.digests()), (self.checksums, self.schema, self.rows))
                return
            refusal = self.setup('install-schema', code=1)
            self.assertEqual((self.applied(), self.catalogue(), self.digests()), (self.checksums, self.schema, self.rows))
            # How the operator tells this from a wrong address (docs/upgrade-2x.md, section 4): `check` waits for nobody.
            self.assertEqual(self.setup('check', code=1)['missing'], ['install-schema'])
        self.assertIn('setup_failed', str(refusal))
        self.setup('install-schema')

    # ---- every stored answer ----

    def test_every_answer_of_the_earlier_website_is_the_same_on_the_upgraded_database(self):
        self.assertEqual(self.unlike(EARLIER, 'upgraded'), set())
        self.every_case_tells_its_money(EARLIER)

    def test_every_answer_of_this_website_is_the_earlier_ones(self):
        """But for its release and the list of what it can do."""
        self.assertEqual(self.unlike(RELEASE, 'upgraded'), HELLO)
        self.every_case_tells_its_money(RELEASE)

    # ---- the minutes between ----

    def test_the_earlier_website_works_on_over_the_upgraded_database(self):
        """Half-way visitors, new ones, the team's every screen and write, and the background worker."""
        said = {}
        for stage in ('earlier', 'upgraded'):
            self.back_to(stage)
            said[stage] = [self.site(EARLIER, command) for command in ('half_way', 'carry_on', 'worker')]
        # The two calls booked meanwhile have their entry in her calendar to make (093); the rest is the same.
        waiting = [said[stage][2]['due'].pop('booking_records') for stage in ('earlier', 'upgraded')]
        self.assertEqual(waiting[1] - waiting[0], 2 if CALENDAR_COPIES_ARE_NEW else 0)
        self.assertEqual(said['upgraded'], said['earlier'])
        half_way, steps, worker = said['upgraded']
        self.assertEqual(half_way, {'message': True, 'email': True, 'calendar': True, 'states': ['sent', 'completed', 'retry_wait']})
        self.assertEqual({name: said for name, said in steps.items() if said[0] not in (200, 202)}, {})
        self.assertGreater(len(steps), 60)
        self.assertIn('sent', worker['reminder'])

    def test_the_earlier_move_function_stays_for_the_earlier_website(self):
        """088 gives the move one more argument, with a default: the earlier website's call still finds it."""
        self.back_to('upgraded')
        self.assertEqual(self.db.scalar('SELECT ' + MOVE + ' IS NULL;'), 't')
        self.assertEqual(self.db.scalar("SELECT pronargs||' '||pronargdefaults FROM pg_proc WHERE proname='studio_appointment_reschedule' AND "
                                        "pronamespace='appointment_system'::regnamespace;"), '9 1')

    def test_this_website_over_the_earlier_database_does_the_old_and_refuses_the_new_whole(self):
        """The wrong order (the website published before the database is upgraded): nothing is half done."""
        self.assertEqual(self.unlike(RELEASE, 'earlier'), HELLO)
        self.back_to('earlier')
        each = 'SELECT jsonb_object_agg(id,md5(b::text)) FROM appointment_system.bookings b;'
        before = self.db.value(each)
        steps = self.site(RELEASE, 'new_things')
        if not WAYS_ARE_NEW:
            self.everything_works(steps)
            return
        self.assertEqual({name: steps[name] for name in ('move with who asked', 'website settings', 'ways and fees', 'customer cancels',
                                                         'chat: checkout')},
                         {'move with who asked': [503, 'plug_unavailable'], 'website settings': [422, 'invalid_request'],
                          'ways and fees': [403, 'not_allowed'], 'customer cancels': [503, 'temporarily_unavailable'],
                          'chat: checkout': [422, 'invalid_request']})
        self.assertEqual(steps['message pack'][0], 'raised')
        # The one booking that changed is the late payment, which the earlier release takes too.
        after, late = self.db.value(each), json.loads(self.facts.read_text())['people']['paying_late']['booking']
        self.assertEqual({booking for booking in before.keys() | after.keys() if before.get(booking) != after.get(booking)}, {late})
        self.assertEqual(self.changed() & {'slot_claims', 'staff_appointment_actions', 'booking_refund_items', 'booking_policies',
                                           'intake_settings', 'message_packs', 'company_configuration_actions', 'provider_profiles'}, set())

    def test_the_worker_is_not_bound_to_a_database_that_is_not_upgraded(self):
        """`bind-worker` run too early would let this release's worker loose on the earlier database."""
        self.back_to('earlier')
        if not ADDED:
            # Already where it has to be: the worker is bound without the upgrade's own step.
            self.assertEqual(self.setup('bind-worker')['status'], 'bound')
            self.assertEqual(self.changed(), {'worker_release'})
            return
        self.setup('bind-worker', code=1)
        self.assertEqual(self.changed(), set())

    def test_the_worker_rests_between_the_website_and_bind_worker(self):
        rests = {'plan': [409, 'release_mismatch'], 'processed': 0}
        self.back_to('upgraded')
        self.assertEqual(self.site(RELEASE, 'worker'), rests)
        self.assertEqual(self.changed() - {'message_jobs'}, SCHEMA_CHANGE)
        self.back_to('bound')
        self.assertEqual(self.site(EARLIER, 'worker'), rests)

    def test_work_the_earlier_worker_had_taken_is_finished_after_bind_worker(self):
        """Its message is recorded. Its email and calendar event are refused, then taken again: an email keeps the key by
        which the provider knows it."""
        self.back_to('bound')
        self.assertEqual(self.site(RELEASE, 'half_way'), {'message': True, 'email': 'refused', 'calendar': 'refused',
                                                          'states': ['sent', 'processing', 'processing']})
        self.db.sql("UPDATE appointment_system.delivery_jobs SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE state='processing';")
        worker = self.site(RELEASE, 'worker')
        self.assertEqual(worker['plan'], [200, None])
        self.assertIn('sent', worker['reminder'])
        self.assertEqual([worker['due'][lane] for lane in ('messages', 'notification_email')], [0, 0])
        job = json.loads(self.facts.read_text())['email_job']['id']
        self.assertEqual(self.db.scalar("SELECT state FROM appointment_system.delivery_jobs WHERE id='" + job + "';"), 'completed')
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.message_jobs WHERE lane='messages' AND state='failed';"), '0')

    # ---- this release's work on the earlier rows ----

    def test_the_earlier_rows_do_everything_this_release_does(self):
        self.back_to('bound')
        carried = self.site(RELEASE, 'carry_on')
        self.assertEqual({name: said for name, said in carried.items() if said[0] not in (200, 202)}, {})
        self.back_to('bound')
        self.everything_works(self.site(RELEASE, 'new_things'))
        self.assertEqual(self.site(RELEASE, 'worker')['plan'], [200, None])
        # From here an earlier website that has no ways to talk cannot serve everything: it goes back only before the new
        # settings are used.
        steps = self.site(EARLIER, 'carry_on')
        self.assertEqual({name: steps[name][0] for name in ('master fees.save', 'master website.save')},
                         dict.fromkeys(('master fees.save', 'master website.save'), 422 if WAYS_ARE_NEW else 200))

    def everything_works(self, steps):
        rows = steps.pop('rows')
        self.assertEqual(steps['message pack'], 'loaded')
        for name in ('move with who asked', 'website settings', 'ways and fees', 'my booking', 'customer cancels', 'pays late', 'chat: checkout'):
            self.assertEqual(steps[name][0], 200, (name, steps[name]))
        self.assertEqual((rows['paid_one_change']['state'], rows['paid_free_until']['state']), ('cancelled', 'confirmed'))
        self.assertIsNotNone(steps['my booking says'])

    def bind_earlier(self):
        """The earlier release's own command; 2.0.0-rc.3's accepts no later migration, so the guide has a line for it."""
        if BINDS_BACK:
            bound = self.setup('bind-worker', project=self.earlier_project)
            self.assertEqual((bound['before'], bound['release_digest']), ('other', self.earlier_digest))
            return
        before = self.digests()
        self.assertIn('setup_schema_missing', str(self.setup('bind-worker', code=1, project=self.earlier_project)))
        self.assertEqual(self.digests(), before)
        guide = (RELEASE / 'docs/upgrade-2x.md').read_text()
        line = guide[guide.index('SELECT appointment_system.configure_worker_release('):].split('`')[0]
        self.db.sql(line.replace('<content_digest>', self.earlier_digest))

    def test_the_way_back_before_the_new_settings_are_used(self):
        """The earlier website published again and its worker bound again; the database stays as it is."""
        self.back_to('bound')
        self.bind_earlier()
        self.assertEqual({name: said for name, said in self.site(EARLIER, 'carry_on').items() if said[0] not in (200, 202)}, {})
        self.assertEqual(self.site(EARLIER, 'worker')['plan'], [200, None])
        # The earlier package refuses a database that is further than itself; one with the same files it takes as it is.
        said = self.setup('install-schema', code=1 if ADDED else 0, project=self.earlier_project)
        self.assertIn('setup_failed' if ADDED else 'schema_verified', str(said))
        # What this release's website took and changed in the meantime is read there too, every booking of it.
        self.back_to('bound')
        self.site(RELEASE, 'carry_on')
        self.bind_earlier()
        read = {tuple(path): value for path, value in self.site(EARLIER, 'answers')['answers']}
        first = {path[0]: value for path, value in read.items() if path[1:] == (0,)}
        self.assertGreater(len(first), 300)
        self.assertEqual({name: value for name, value in first.items() if value not in (200, 202, 404, 403, 409, 422)}, {})

    # ---- copies ----

    def test_a_copy_by_each_release_and_what_the_other_does_with_it(self):
        before, after = str(self.home / 'before.age'), str(self.home / 'after.age')
        self.back_to('earlier')
        made = self.site(EARLIER, 'backup', UPGRADE_ARCHIVE=before)
        self.assertGreater(made['bookings'], 20)
        # Between the two steps no copy is made: the database and the package do not name the same release. Where this
        # release adds no migration the database is still the earlier release's own, whose copy goes on.
        self.back_to('upgraded')
        self.assertEqual(self.site(RELEASE, 'backup', UPGRADE_ARCHIVE=after), {'refused': 'backup_release_mismatch'})
        self.assertEqual(self.site(EARLIER, 'backup', UPGRADE_ARCHIVE=str(self.home / 'between.age')),
                         {'refused': 'backup_source_migrations_mismatch'} if ADDED else made)
        self.back_to('bound')
        self.assertEqual(self.site(RELEASE, 'backup', UPGRADE_ARCHIVE=after), made)
        self.assertEqual(self.site(RELEASE, 'read_backup', UPGRADE_ARCHIVE=after)['migration_count'], len(self.checksums) + ADDED)
        # The copy of just before: refused by this release's check, read by the earlier one's.
        self.assertEqual(self.site(RELEASE, 'read_backup', UPGRADE_ARCHIVE=before), {'refused': 'backup_identity_invalid'})
        self.assertEqual(self.site(EARLIER, 'read_backup', UPGRADE_ARCHIVE=before)['migration_count'], len(self.checksums))
        # Restored outside the package it holds every row, but by design neither the schema's owner nor any login's
        # rights: this release's upgrade refuses it whole, or, with no migration to add, finds nothing to do and leaves
        # it as it is. The way back with everything is the database provider's own copy (the stages of this test are
        # such copies).
        self.site(EARLIER, 'open_backup', UPGRADE_ARCHIVE=before)
        with psycopg.connect(host=self.folder, dbname='template1', user='postgres', autocommit=True) as admin:
            admin.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='postgres'")
            admin.execute('DROP DATABASE postgres')
            admin.execute('CREATE DATABASE postgres')
        self.db.sql('CREATE EXTENSION IF NOT EXISTS btree_gist;')
        with (self.home / 'before.dump').open('rb') as dump:
            subprocess.run(['docker', 'exec', '-i', '--user', 'postgres', TARGET, 'pg_restore', '-U', 'postgres', '-d', 'postgres',
                            '--no-owner', '--exit-on-error'], stdin=dump, check=True, capture_output=True, timeout=120)
        self.assertEqual(self.changed(), set())
        said = self.setup('install-schema', code=1 if ADDED else 0)
        self.assertIn('setup_failed' if ADDED else 'schema_verified', str(said))
        self.assertEqual((self.applied(), self.changed()), (self.checksums, set()))


if __name__ == '__main__':
    unittest.main()

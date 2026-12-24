"""`tools/setup.py connect-google` on a database (2.0.0-rc.3): a connected person's row of `google_resources`, written by the
schema owner from the hosting's own entry, without which no approval link can be made for her; and what of a website in use
it touches: nothing. The database is the one `test_sql_connect_person` installs. Every person, address and client is
invented; nothing is called."""
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from uuid import uuid4

from psycopg.types.json import Jsonb

from appointment_system.configuration import PERSON_EMAILS, with_private_addresses
from appointment_system.google_oauth import RESOURCE_SCOPES
from appointment_system.settings import Installation
from tools import setup
from . import plug_fixtures
from .test_google_resources import DESKTOP, WEB
from .test_sql_connect_person import ASHA, NEW, Installed

ENTRY = {'owner_email': ASHA, 'active_client': WEB, 'retained_clients': [WEB, DESKTOP]}
ROW = "SELECT to_jsonb(r)-'updated_at' FROM appointment_system.google_resources r WHERE resource='calendar_asha'"
APPROVAL = setup.PERSON_FOLLOW[-1:]


class ConnectGoogle(Installed):
    def setUp(self):
        super().setUp()
        self.forget()
        self.addCleanup(self.forget)
        self.connected = self.facts | {name: {'asha': ASHA, 'bina': NEW} for name in setup.PERSON_MAPS}
        self.store(self.connected)

    def forget(self):
        self.connection.execute('TRUNCATE appointment_system.google_resources,appointment_system.google_resource_grants,'
                                'appointment_system.plug_leases CASCADE')
        self.connection.execute("DELETE FROM appointment_system.control_company_sessions WHERE subject='plug-team'")

    def run_step(self, person='asha', *, document=None, dry_run=False, **changes):
        return setup.connect_google(self.connection, Installation.parse(document or self.connected), person, ENTRY | changes, dry_run=dry_run)

    def code(self, code, *arguments, **options):
        before = self.rows()
        with self.assertRaises(setup.SetupError) as caught:
            self.run_step(*arguments, **options)
        self.assertEqual(str(caught.exception), code)
        # The database's own words, which could name an address, are never shown with it.
        self.assertTrue(caught.exception.__suppress_context__ or caught.exception.__context__ is None)
        self.assertEqual(self.rows(), before)

    def rows(self):
        """Every resource row, with the time of its last change: an equal state is not even touched."""
        return self.one("SELECT coalesce(jsonb_object_agg(resource,to_jsonb(r)),'{}') FROM appointment_system.google_resources r")

    def approve(self, client=WEB):
        identifier = str(uuid4())
        self.assertTrue(self.one('SELECT appointment_system.install_resource_grant(%s,0,%s,%s,%s,%s,%s,%s,%s,NULL,%s)', (
            'calendar_asha', identifier, '123456789', ASHA, client, ['calendar_asha'], Jsonb(sorted(RESOURCE_SCOPES['calendar'])),
            'ciphertext' * 20, 'v1')))

    def test_her_row_is_written_once_and_a_website_in_use_does_not_notice(self):
        self.booking(True)
        before = self.everything()
        self.assertEqual(self.run_step(), {'status': 'connected', 'changed': True, 'follow': list(APPROVAL)})
        row = self.one(ROW)
        self.assertEqual({name: row[name] for name in ENTRY}, ENTRY)
        self.assertEqual((row['grant_id'], row['revision']), (None, 0))
        # Booking stays on, no job is queued, and the published read keeps its revision.
        self.assertEqual(self.everything(), before)
        saved = self.rows()
        self.assertEqual(self.run_step(), {'status': 'unchanged', 'changed': False, 'follow': list(APPROVAL)})
        self.assertEqual(self.run_step(retained_clients=[DESKTOP, WEB])['status'], 'unchanged')
        self.assertEqual(self.rows(), saved)

    def test_only_her_own_row_is_written(self):
        self.run_step('bina', owner_email=NEW)
        bina = self.rows()
        self.run_step()
        self.assertEqual({name: row for name, row in self.rows().items() if name != 'calendar_asha'}, bina)
        self.assertEqual(set(self.rows()), {'calendar_asha', 'calendar_bina'})

    def test_a_dry_run_checks_everything_and_changes_nothing(self):
        self.assertEqual(self.run_step(dry_run=True), {'status': 'would_connect', 'changed': False, 'dry_run': True})
        self.assertEqual(self.rows(), {})
        self.run_step()
        saved = self.rows()
        self.assertEqual(self.run_step(dry_run=True), {'status': 'unchanged', 'changed': False, 'dry_run': True})
        self.assertEqual(self.run_step(dry_run=True, retained_clients=[WEB])['status'], 'would_connect')
        self.assertEqual(self.rows(), saved)
        self.approve(DESKTOP)
        self.code('setup_google_client_needed', dry_run=True, retained_clients=[WEB])

    def test_a_client_her_saved_approval_was_given_to_must_stay(self):
        self.run_step()
        self.approve(DESKTOP)
        grant = self.one(ROW)['grant_id']
        self.code('setup_google_client_needed', retained_clients=[WEB])
        # Clients change around it; the approval stays, so nothing is left for her to do.
        third = '555-another.apps.googleusercontent.com'
        self.assertEqual(self.run_step(active_client=third, retained_clients=[third, DESKTOP]), {'status': 'connected', 'changed': True, 'follow': []})
        self.assertEqual((self.one(ROW)['grant_id'], self.one(ROW)['active_client']), (grant, third))

    def test_the_file_and_the_database_must_be_the_same_installation(self):
        self.code('setup_installation_mismatch', document=self.facts)  # not yet `connect-person`
        self.code('setup_installation_mismatch', document=self.connected | {'label': 'Another practice'})

    def test_what_the_database_refuses_is_refused(self):
        self.code('setup_google_refused', owner_email=NEW)
        self.code('setup_google_refused', active_client='555-unknown.apps.googleusercontent.com')
        made = self.one("SELECT pg_get_functiondef('appointment_system.configure_google_resources(jsonb)'::regprocedure)")
        self.addCleanup(self.connection.execute, made)
        self.connection.execute('CREATE OR REPLACE FUNCTION appointment_system.configure_google_resources(p_resources jsonb) '
                                'RETURNS boolean LANGUAGE sql AS $f$SELECT false$f$')
        self.code('setup_google_refused')

    def test_the_whole_way_from_a_new_person_to_her_approval_link(self):
        """`connect-person`, then `connect-google`: only now the room can make the link she approves with, on her own client."""
        self.store(self.facts)
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'project.json'
            file.write_text(json.dumps(self.facts), encoding='utf-8')
            setup.connect_person(self.connection, Installation.parse(self.facts), file, 'asha', ASHA, ASHA)
            # As the website and every tool read the file it wrote: her address from the protected value.
            published = with_private_addresses(json.loads(file.read_text(encoding='utf-8')), {PERSON_EMAILS: json.dumps({'asha': ASHA})})
        statement = lambda text: self.connection.execute(text)
        room = SimpleNamespace(sql=statement, scalar=lambda text: statement(text).fetchone()[0])
        session, csrf, _, _ = plug_fixtures.lease(room, role='master')
        link, access, body = str(uuid4()), uuid4().hex * 2, uuid4().hex * 2
        ask = ('SELECT appointment_system.issue_resource_connect_link(%s,%s,%s,%s,%s,%s,%s)',
               (session, csrf, link, 'calendar_asha', 'Her calendar joins the website', access, body))
        self.assertIsNone(self.one(*ask))
        self.assertEqual(self.run_step(document=published)['status'], 'connected')
        self.assertEqual(self.one(*ask)['id'], link)
        self.assertEqual(self.one('SELECT appointment_system.connect_resource_link_context(%s,%s)', (link, access)),
                         {'resource': 'calendar_asha', 'client_id': WEB, 'owner_email': ASHA})
        self.approve()
        self.assertEqual(self.run_step(document=published), {'status': 'unchanged', 'changed': False, 'follow': []})


if __name__ == '__main__':
    unittest.main()

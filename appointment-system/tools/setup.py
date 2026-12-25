"""First installation and company enrolment; never invoked by the web host.

Version 2.0 keeps no human password (contract `docs/room-plug.md` §6, §22): people sign in at the room, which reaches
this website only through the plug. `enroll-company` makes the installation's two company identities the plug's
leases use (`plug-team` for the team, `plug-client` for the client owner) through 062's `plug_provision_identities()`:
no password, no set-up link, nothing asked and nothing secret printed. Running it again changes nothing. `initialize`
also approves the five removal policies (`tools.privacy.approve_all`, chunk 04 D7), so the daily removal after the
backup works from the first day.

`bind-worker` (2.0.0-rc.2) binds the website's worker to this installed release: as the owner login, after the check
that the stored installation is this one, `configure_worker_release` with the package's own content digest (the value
the website and the worker's `BOOKING_RELEASE_DIGEST` carry), only when `worker_release` does not already name it.
Until then every worker run answers `release_mismatch`. A database without all of this release's migrations is refused
(2.0.0-rc.3): binding it would stop the worker of the website still published. One with a later release's migrations as
well is bound (2.0.0-rc.4): that is how a website goes back to this release. Binding also queues the coming chats and
calls for every calendar connected already (093). Running it again changes nothing.

`connect-email --account <label> --key <label>` (2.0.0-rc.3) tells the database which account the website's emails leave
from: it reads the hosting's own BOOKING_EMAIL_CONNECTION as the website does (this installation, environment and sender),
refuses when its two labels are not the declared ones, and writes the first row with `configure_mail_connection`. Until
then no email leaves and nothing says so. Running it again changes nothing; a row with other labels is refused.

`connect-person --person <id> [--reason <why>] [--dry-run]` (2.0.0-rc.3) saves the notice address and the calendar address
of a person the settings already hold, together or not at all (migration 089's `connect_person`). Both come from
BOOKING_PERSON_NOTICE_EMAIL and BOOKING_PERSON_CALENDAR_EMAIL, never from the command line, and are never printed. Booking
is closed for the step and asked back on when it was on, in one transaction. A payment already under way would lose its
time that way, so while a customer is paying the step is refused with `setup_payment_under_way` and changes nothing: run
it again in a quarter of an hour. Then `appointment-settings/project.json` gets
the same two entries, each with the word BOOKING_PERSON_EMAILS in place of the address: the file is public, so the protected
value of that name holds the address, on the hosting before the file is published (`configuration.with_private_addresses`).
A dry run does everything and takes all of it back. Running it again changes nothing.

`connect-google --person <id> [--dry-run]` (2.0.0-rc.3) writes that person's row in `google_resources`, without which nobody
can approve her calendar at Google: it reads the hosting's own BOOKING_GOOGLE_RESOURCES as the website does, takes her entry
only when it names her saved calendar address, and writes it with `configure_google_resources`. Booking may stay on: no
reader of the row closes or opens anything before she approves. Running it again changes nothing.

`initialize` (2.0.0-rc.3) starts a new website with `email_required` on when its settings file does not say (RD-207); a
move from 1.x and an upgrade never pass here, so their setting stays as it was.

`check` (2.0.0-rc.3), the set-up's last step, only reads: it names every step above that this database still lacks, in
order, and answers 1 while one is missing.

`change-address --origin <new address> [--alias <address>]...` (chunk 04 item D3) moves the installation to a new website
address after installation: as the maintenance login, migration 082's `operator_change_address` replaces the stored
installation with the same one whose address and aliases alone are new; then `appointment-settings/project.json` gets the
same two members, and the answer lists everything outside the database that names the address (`follow`), each with its
new value. Running it again changes nothing in the database and prints the list again. The change publishes the booking
switch again (082), so a payment made in that minute goes to the team's review, as after any press of the switch; this
login cannot read bookings, so the command cannot look first: choose a quiet hour. Runbook: `docs/change-of-address.md`.

A value a step cannot do without (the database address of its login; BOOKING_TEAM_EMAIL when the project file names no team
address) that is not there is refused before any database is opened: `setup_value_missing`, with the value's name in `value`.
"""
import argparse
from contextlib import contextmanager
import json
import os
import re
import sys
import tempfile
from pathlib import Path

# Direct invocation is supported on Windows and Linux without global imports.
# The installed script is always tools/setup.py inside its complete copy.
_entry=Path(__file__).absolute()
if any(path.is_symlink() for path in (_entry,*_entry.parents)):
    raise SystemExit('Contained setup links are forbidden.')
_root=_entry.parents[1]
sys.path[:0]=[str(_root),str(_root/'engine')]

from psycopg.types.json import Jsonb
from appointment_system.configuration import PERSON_EMAILS,PERSON_MAPS,PersonEmailsRefused,ValueMissing,person_emails
from appointment_system.settings import Installation,BusinessSettings


class SetupError(Exception):
    """A stable code, and beside it only facts that are safe to print (`value`: the name of a value, never its content)."""

    def __init__(self,code,**facts):
        super().__init__(code)
        self.facts=facts


def owner_login(connection,target):
    """Refuses any login but the schema owner's of the declared migration target."""
    actual=connection.execute("SELECT current_database(),session_user,pg_has_role(session_user,'appointment_system_owner','MEMBER')").fetchone()
    if actual!=(target['database'],target['role'],True):raise SetupError('setup_owner_required')


@contextmanager
def owner(connection,installation):
    if not isinstance(installation,Installation) or not connection.autocommit:
        raise SetupError('setup_target_invalid')
    target=installation.document['database_targets'].get('migration')
    if target is None:raise SetupError('setup_target_invalid')
    from appointment_system import site_purge
    with connection.transaction():
        connection.execute("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'")
        connection.execute('SELECT pg_advisory_xact_lock(83124,5)')
        connection.execute('SELECT pg_advisory_xact_lock(83124,4)')
        owner_login(connection,target)
        yield
        # S16: the revision this owner transaction left for the page-clearing call, read before the commit.
        revision=site_purge.pending(connection)
    # After the commit (every team tool's owner step passes here): the website clears its pages once.
    site_purge.committed(revision)


def stored_revision(connection):
    """The read's stored revision, or None before the schema has the read (install-schema's before and after)."""
    if not connection.execute("SELECT to_regclass('appointment_system.public_read_state') IS NOT NULL").fetchone()[0]:return None
    row=connection.execute('SELECT revision FROM appointment_system.public_read_state WHERE singleton').fetchone()
    return row[0] if row else None


def installed(connection,installation):
    row=connection.execute('SELECT specification FROM appointment_system.installation WHERE singleton').fetchone()
    if row is None or row[0]!=installation.document:raise SetupError('setup_installation_mismatch')


def initialize(connection,installation,business):
    if not isinstance(business,BusinessSettings):raise SetupError('setup_business_invalid')
    with owner(connection,installation):
        previous=connection.execute('SELECT specification FROM appointment_system.installation WHERE singleton').fetchone()
        if previous is not None:
            installed(connection,installation)
            return {'status':'existing','changed':False}
        # RD-207: every visitor of a new website leaves an email, unless its settings file says otherwise.
        connection.execute('SELECT appointment_system.configure_installation(%s,%s,false)',
            (Jsonb(installation.document),Jsonb({'email_required':True}|business.document)))
        # Chunk 04 D7: the five removal policies approved in the same owner transaction (as the move tool's step 5),
        # so the daily removal after the backup works from the first day; every record is kept at least 366 days.
        from tools.privacy import approve_all
        approve_all(connection)
        return {'status':'initialized','booking_enabled':False,'changed':True}



def configure_resource_calendars(connection,installation,*,expected_profile,expected_worker,new_worker):
    """Atomically fence an idle old release before adding private calendar work.

    The caller prepares and verifies the complete new app/worker first. This is
    an owner setup operation, never a web endpoint or a reset of live work.
    """
    from appointment_system.serialization import fingerprint
    if (not isinstance(installation,Installation) or not installation.document.get('resource_calendars')
        or any(type(value) is not str or not re.fullmatch(r'[a-f0-9]{64}',value)
               for value in (expected_profile,expected_worker,new_worker))):
        raise SetupError('setup_calendar_cutover_invalid')
    with owner(connection,installation):
        saved=connection.execute('SELECT specification FROM appointment_system.installation WHERE singleton FOR UPDATE').fetchone()
        state=connection.execute('SELECT enabled,requested_enabled FROM appointment_system.control_product_state WHERE singleton FOR UPDATE').fetchone()
        worker=connection.execute('SELECT release_digest,active_run,active_until FROM appointment_system.worker_release WHERE singleton FOR UPDATE').fetchone()
        if saved is None or fingerprint(saved[0])!=expected_profile:
            raise SetupError('setup_installation_changed')
        target=installation.document
        if {k:v for k,v in saved[0].items() if k!='resource_calendars'}!={k:v for k,v in target.items() if k!='resource_calendars'}:
            raise SetupError('setup_installation_mismatch')
        if state!=(False,False):raise SetupError('setup_booking_must_be_closed')
        if worker is None or worker[0]!=expected_worker:raise SetupError('setup_worker_release_changed')
        if worker[1:]!=(None,None):raise SetupError('setup_worker_busy')
        busy=connection.execute("""SELECT
         EXISTS(SELECT 1 FROM appointment_system.delivery_jobs WHERE lease_expires_at>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.enquiry_delivery_jobs WHERE lease_expires_at>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.booking_verification_mail WHERE lease_expires_at>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.provider_inbox WHERE lease_expires_at>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.payment_orders WHERE lease_expires_at>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.payment_cases WHERE financial_lease_until>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.google_resource_grants WHERE refresh_lease_until>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.google_connections WHERE refresh_lease_until>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.google_workbooks WHERE lease_until>clock_timestamp()) OR
         EXISTS(SELECT 1 FROM appointment_system.control_publications WHERE lease_until>clock_timestamp())""").fetchone()[0]
        if busy:raise SetupError('setup_delivery_busy')
        connection.execute('SELECT appointment_system.configure_worker_release(%s)',(new_worker,))
        result=connection.execute('SELECT appointment_system.configure_resource_calendars(%s,%s)',
            (expected_profile,Jsonb(target['resource_calendars']))).fetchone()[0]
        if result.get('profile_digest')!=fingerprint(target):raise SetupError('setup_installation_mismatch')
        installed(connection,installation)
        return {'status':'calendars_configured','profile_digest':result['profile_digest'],'worker_digest':new_worker,'booking_enabled':False}


LOGINS=('web','staff','worker','company','backup','maintenance','journal','public_read','provider')


def saved_login(connection,installation,purpose):
    """The registration saved for this purpose's declared login (or None), and the one `register-logins` makes."""
    role=installation.document['database_targets'][purpose]['role']
    row=connection.execute('SELECT purpose,installation_id::text,environment,writer_contract,enabled FROM appointment_system.caller_logins WHERE login_role=%s',(role,)).fetchone()
    return row,(purpose,installation.installation_id,installation.document['environment'],1,True)


def register(connection,installation):
    """Register declared existing provider-created logins without rotating passwords."""
    with owner(connection,installation):
        installed(connection,installation)
        targets=installation.document['database_targets']
        purposes=tuple(name for name in LOGINS if name in targets)
        for purpose in purposes:
            declared=targets[purpose]
            row=connection.execute('SELECT rolcanlogin FROM pg_roles WHERE rolname=%s',(declared['role'],)).fetchone()
            if row!=(True,):raise SetupError('setup_database_login_missing')
            previous,expected=saved_login(connection,installation,purpose)
            if previous is not None and previous!=expected:raise SetupError('setup_database_login_requires_review')
        for purpose in purposes:
            accepted=connection.execute('SELECT appointment_system.provision_login(%s,%s)',
                (targets[purpose]['role'],purpose)).fetchone()
            if accepted!=(True,):raise SetupError('setup_database_login_rejected')
        return {'status':'registered','purposes':list(purposes),'passwords_changed':False}


# `bind-worker` (2.0.0-rc.2, RD-176): the worker's every run starts with `begin_recovery_run`, which answers
# `release_mismatch` until `worker_release` names the release the worker and the website run; only the schema owner's
# `configure_worker_release` writes that row.
WORKER_RELEASE='SELECT release_digest FROM appointment_system.worker_release WHERE singleton FOR UPDATE'
DIGEST=re.compile(r'[a-f0-9]{64}')


def schema_current(connection):
    """The database holds each of this release's migrations as this release has it (`install-schema` has run); a later
    release's may be there too, on the way back from it (2.0.0-rc.4)."""
    from appointment_system.migrate import migration_sources
    if not connection.execute("SELECT to_regclass('appointment_system.schema_migrations') IS NOT NULL").fetchone()[0]:return False
    applied=dict(connection.execute('SELECT version,sha256 FROM appointment_system.schema_migrations').fetchall())
    return applied.items()>={name:checksum for name,_,checksum in migration_sources()}.items()


def bind_worker(connection,installation,digest):
    """`bind-worker`: the worker bound to the installed package's own content digest, inside the owner step after the
    checks of the installation and the migrations. A row that already names it is left alone (`configure_worker_release`
    also ends the worker's active run); the answer says how the row stood before: absent, same or other."""
    if not isinstance(digest,str) or DIGEST.fullmatch(digest) is None:raise SetupError('setup_release_invalid')
    with owner(connection,installation):
        installed(connection,installation)
        if not schema_current(connection):raise SetupError('setup_schema_missing')
        row=connection.execute(WORKER_RELEASE).fetchone()
        before='absent' if row is None else 'same' if row[0]==digest else 'other'
        if before!='same':connection.execute('SELECT appointment_system.configure_worker_release(%s)',(digest,))
    return {'status':'bound','before':before,'changed':before!='same','release_digest':digest}


def enroll(connection,installation):
    """`enroll-company`: the two company identities, made once (062's `plug_provision_identities`)."""
    with owner(connection,installation):
        installed(connection,installation)
        made=connection.execute('SELECT appointment_system.plug_provision_identities()').fetchone()[0]
    return {'status':'enrolled','changed':made['made']>0,'identities':['plug-team','plug-client']}


# `connect-email` (2.0.0-rc.3): before every email `valid_mail_binding` (011) compares this row with the account and key
# the website sends with; without the row each email is put back without an error until it "needs a look". A website moved
# from 1.x brings its row along; a new one had no step that writes it.
EMAIL_VALUE='BOOKING_EMAIL_CONNECTION'
EMAIL_ROW='SELECT account_id,active_key_id FROM appointment_system.mail_connection WHERE singleton'
EMAIL_ALLOWANCE=(100,3000)  # a day, a month: the most the database takes; the website's own email_budget is the limit that counts
SENDING_KEY=re.compile(r're_[A-Za-z0-9_-]{16,}')


def hosting_email(raw):
    """The hosting's sending connection, read exactly as the website reads it at start-up."""
    from appointment_system.email_configuration import connection
    try:return connection(raw)
    except ValueError:raise SetupError('setup_email_connection_invalid') from None


def declared_email(raw,account,key):
    """The hosting's sending connection, only when its account and active key carry the two declared labels."""
    from appointment_system.email_configuration import ID
    if any(not ID.fullmatch(label) or SENDING_KEY.fullmatch(label) for label in (account,key)):
        raise SetupError('setup_email_label_invalid')
    if not raw:raise SetupError('setup_email_connection_missing')
    declared=hosting_email(raw)
    if declared.account_id!=account:raise SetupError('setup_email_account_differs')
    if declared.active_key_id!=key:raise SetupError('setup_email_key_differs')
    return declared


def connect_email(connection,installation,declared):
    """`connect-email`: the first row of the sending account, inside the owner step after the installation check: labels
    and past senders only, never a key. A row that already names this account and key is left alone; any other is
    refused, because an email already tried stays tied to the account and key it was tried with."""
    from dataclasses import asdict
    with owner(connection,installation):
        installed(connection,installation)
        row=connection.execute(EMAIL_ROW+' FOR UPDATE').fetchone()
        if row is None:
            connection.execute('SELECT appointment_system.configure_mail_connection(%s,%s,%s)',(Jsonb({
                'account_id':declared.account_id,'active_key_id':declared.active_key_id,'retained_keys':list(declared.keys),
                'legacy_identities':[asdict(item) for item in declared.identities if item.format!='resend-v1']}),*EMAIL_ALLOWANCE))
        elif row!=(declared.account_id,declared.active_key_id):raise SetupError('setup_email_saved_differs')
    return {'status':'connected','changed':row is None}


# `connect-person` (2.0.0-rc.3): the two values hold addresses, so they are read from the environment only.
PERSON_VALUES=('BOOKING_PERSON_NOTICE_EMAIL','BOOKING_PERSON_CALENDAR_EMAIL')
PERSON_REASON='Person connected by the set-up tool'
# 089's refusals as this command's codes; the same rules in `person_connected` name them before anything is closed.
PERSON_REFUSALS={'person not in settings':'setup_person_unknown','invalid address':'setup_person_address_invalid',
                 'addresses must be the same':'setup_person_addresses_differ','calendar already saved':'setup_person_calendar_saved',
                 'address of another person':'setup_person_address_taken','too many people':'setup_person_limit'}
# What is left after it, in order: nothing outside the database and the project file is changed by the command.
PERSON_FOLLOW=(
    'BOOKING_PERSON_EMAILS on the website\'s hosting, before the website is published with the new project file: one line, '
    '{"<person>": "<address>"}, with everybody the file marks with this word; without her in it the website does not start',
    "BOOKING_PERSON_EMAILS as a secret of the website's repository, the same line, for the backup workflows",
    'appointment-settings/project.json: rewritten by this command, with the word in place of her address; commit it and '
    'publish the website again',
    "BOOKING_GOOGLE_RESOURCES on the website's hosting: the entry calendar_<person> with the same calendar address, once the "
    'website is published with the new project file',
    'tools/setup.py connect-google --person <person>: the same entry in the database, once the website runs with that value',
    "the person's own approval at Google, from the room's calendar link")


class _TakenBack(Exception):
    """Raised at the end of a dry run, so the owner transaction takes everything back."""


def person_connected(document,business,person,notice,calendar):
    """089's rules on the documents themselves: the installation with the person's two entries, or a refusal in 089's words
    (ValueError). An installation that already has them is answered unchanged."""
    from appointment_system.settings import email
    known={item['id'] for item in business['providers'] if item['status'] in ('active','draft')}
    if person=='default' or person not in known:raise ValueError('person not in settings')
    for address in (notice,calendar):
        try:valid=email(address)==address
        except ValueError:valid=False
        if not valid:raise ValueError('invalid address')
    if notice!=calendar:raise ValueError('addresses must be the same')
    notices,calendars=(document.get(name,{}) for name in PERSON_MAPS)
    if person in calendars:
        if calendars[person]!=calendar:raise ValueError('calendar already saved')
        return document
    if calendar in calendars.values():raise ValueError('address of another person')
    if len(notices|{person:notice})>100:raise ValueError('too many people')
    return document|{'resource_notifications':notices|{person:notice},'resource_calendars':calendars|{person:calendar}}


def person_marked(project_file,person):
    """The committed file's two maps with the word for this person; everybody else's entries as the file has them. The file is
    public, so her address is never written into it, and one it still holds makes room for the word."""
    from appointment_system.serialization import decode
    committed=decode(Path(project_file).read_bytes())
    return {name:committed.get(name,{})|{person:PERSON_EMAILS} for name in PERSON_MAPS}


def _without(document,person):
    """The installation apart from this person's two entries."""
    rest={name:{key:value for key,value in document.get(name,{}).items() if key!=person} for name in PERSON_MAPS}
    return {key:value for key,value in document.items() if key not in PERSON_MAPS}|{key:value for key,value in rest.items() if value}


def connect_person(connection,installation,project_file,person,notice,calendar,*,reason=PERSON_REASON,dry_run=False,ring=lambda:None):
    """`connect-person`: off (when booking is on), 089's one write, on again, in one owner transaction; then the page
    clearing, the worker's ring and the project file. The stored installation may differ from this project file only by this
    person's own entries, so a run whose file was not written, or a website already published with them, is completed.

    Every press of the switch gives booking a new activation, and a payment made under the earlier one is not accepted any
    more (036's `entry_observe_payment`: `booking_disabled`): the money goes to the team's review and the time is given up.
    So the step waits while somebody pays. `owner` holds both barriers alone from its start, so no such time can be taken
    between this check and the commit."""
    from uuid import uuid4
    import psycopg
    if not 5<=len(reason.strip())<=300 or any(ord(c)<32 or 127<=ord(c)<160 for c in reason):raise SetupError('setup_reason_invalid')
    switch='SELECT appointment_system.operator_booking_switch(%s,%s,%s)'
    booking='untouched'
    try:
        with owner(connection,installation):
            row=connection.execute('SELECT specification,appointment_system.current_business() FROM appointment_system.installation '
                                   'WHERE singleton FOR UPDATE').fetchone()
            if row is None or _without(row[0],person)!=_without(installation.document,person):raise SetupError('setup_installation_mismatch')
            try:target=person_connected(row[0],row[1],person,notice,calendar)
            except ValueError as refusal:raise SetupError(PERSON_REFUSALS[str(refusal)]) from None
            changed=target!=row[0]
            if changed:
                enabled,requested=connection.execute('SELECT enabled,requested_enabled FROM appointment_system.control_product_state '
                                                     'WHERE singleton FOR UPDATE').fetchone()
                if connection.execute("SELECT EXISTS(SELECT 1 FROM appointment_system.bookings b JOIN appointment_system."
                                      "control_product_state c ON c.singleton AND c.enabled AND c.activation_epoch=b.activation_epoch "
                                      "WHERE b.state='held' AND b.hold_expires_at>clock_timestamp())").fetchone()[0]:
                    raise SetupError('setup_payment_under_way')
                if enabled or requested:connection.execute(switch,(uuid4(),False,reason))
                try:connection.execute('SELECT appointment_system.connect_person(%s,%s,%s,%s)',(person,notice,calendar,reason))
                except psycopg.Error as error:
                    raise SetupError(PERSON_REFUSALS.get(error.diag.message_primary,'setup_person_refused')) from None
                if requested:
                    connection.execute(switch,(uuid4(),True,reason));booking='reopening'
                if connection.execute('SELECT specification FROM appointment_system.installation WHERE singleton').fetchone()[0]!=target:
                    raise SetupError('setup_installation_mismatch')
            if dry_run:raise _TakenBack
    except _TakenBack:
        return {'status':'would_connect' if changed else 'unchanged','changed':False,'dry_run':True}
    answer={'status':'connected' if changed else 'unchanged','changed':changed,'booking':booking}
    if booking=='reopening':answer['ring']=ring()
    answer['project_file_written']=_rewrite_members(project_file,person_marked(project_file,person))
    return answer|{'follow':list(PERSON_FOLLOW)}


# `connect-google` (2.0.0-rc.3): the value holds client secrets and addresses, so it is read from the environment only.
GOOGLE_VALUE='BOOKING_GOOGLE_RESOURCES'
GOOGLE_ROW='SELECT owner_email,active_client,retained_clients,grant_id IS NOT NULL FROM appointment_system.google_resources WHERE resource=%s'


def google_entry(raw,installation,person):
    """This person's entry of the hosting's value, read by the website's own parser: her saved address, the active client and
    the retained ones. The parser takes the grants' cipher too, but nothing of the value depends on it, so it gets a key made
    here and dropped: the operator never needs the website's own (BOOKING_GOOGLE_RESOURCE_KEYS)."""
    import secrets
    from appointment_system.google_oauth import GoogleFailure
    from appointment_system.google_resources import ResourceCipher,Resources
    from appointment_system.keys import KeyRing
    from appointment_system.serialization import decode
    address=installation.document.get('resource_calendars',{}).get(person)
    if address is None:raise SetupError('setup_google_person_unknown')
    if not raw:raise SetupError('setup_google_connection_missing')
    name='calendar_'+person
    try:
        entries=decode(raw)['resources']
        if type(entries) is not dict:raise ValueError()
        if name not in entries:raise SetupError('setup_google_entry_missing')
        if not entries[name].get('owner_email'):raise SetupError('setup_google_address_missing')
        if entries[name]['owner_email']!=address:raise SetupError('setup_google_address_differs')
        ring=KeyRing(installation.installation_id,installation.document['environment'],'google-resource-grant','unused',
                     (('unused',secrets.token_bytes(32)),))
        return Resources(raw,ResourceCipher(ring)).metadata()[name]
    except (GoogleFailure,ValueError,TypeError,KeyError,AttributeError):raise SetupError('setup_google_connection_invalid') from None


def connect_google(connection,installation,person,entry,*,dry_run=False):
    """`connect-google`: her row of `google_resources`, inside the owner step after the installation check. The same address
    and clients (in any order) are left alone. A client her saved approval was given to must stay among the retained ones."""
    import psycopg
    name='calendar_'+person
    try:
        with owner(connection,installation):
            installed(connection,installation)
            row=connection.execute(GOOGLE_ROW+' FOR UPDATE',(name,)).fetchone()
            changed=row is None or (row[0],row[1],set(row[2]))!=(entry['owner_email'],entry['active_client'],set(entry['retained_clients']))
            if changed:
                try:saved=connection.execute('SELECT appointment_system.configure_google_resources(%s)',(Jsonb({name:entry}),)).fetchone()
                except psycopg.Error as error:
                    raise SetupError('setup_google_client_needed' if error.sqlstate=='P0409' else 'setup_google_refused') from None
                if saved!=(True,):raise SetupError('setup_google_refused')
            if dry_run:raise _TakenBack
    except _TakenBack:
        return {'status':'would_connect' if changed else 'unchanged','changed':False,'dry_run':True}
    approved=row is not None and row[3]
    return {'status':'connected' if changed else 'unchanged','changed':changed,'follow':[] if approved else list(PERSON_FOLLOW[-1:])}


def missing_steps(connection,installation,digest,email=None):
    """The set-up steps this database still lacks, in the guide's order. Without the schema, or without the installation's
    identity, nothing later can be there or be judged, so that step is named alone."""
    if not schema_current(connection):return ['install-schema']
    if connection.execute('SELECT 1 FROM appointment_system.installation WHERE singleton').fetchone() is None:return ['initialize']
    installed(connection,installation)
    missing=[]
    for purpose in LOGINS:
        if purpose in installation.document['database_targets']:
            saved,expected=saved_login(connection,installation,purpose)
            if saved!=expected:missing=['register-logins']
    identities=connection.execute("SELECT count(*) FROM appointment_system.control_company_identities WHERE subject IN ('plug-team','plug-client')").fetchone()[0]
    if identities!=2:missing.append('enroll-company')
    if connection.execute('SELECT release_digest FROM appointment_system.worker_release WHERE singleton').fetchone()!=(digest,):
        missing.append('bind-worker')
    saved=connection.execute(EMAIL_ROW).fetchone()
    if saved is None or email is not None and saved!=(email.account_id,email.active_key_id):missing.append('connect-email')
    return missing


def check(connection,installation,digest,email=None):
    """`check`: reads only, in one snapshot and without the set-up locks, so a website in use never waits for it. `email`
    the hosting's sending connection when this terminal holds it: the saved labels must then be its own."""
    target=installation.document['database_targets'].get('migration')
    if target is None:raise SetupError('setup_target_invalid')
    with connection.transaction():
        connection.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        connection.execute("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'")
        owner_login(connection,target)
        missing=missing_steps(connection,installation,digest,email)
    return {'status':'incomplete' if missing else 'complete','missing':missing}


# `change-address`: 082's refusals as this command's codes.
ADDRESS_REFUSALS={'invalid installation settings':'setup_address_invalid',
                  'installation changed':'setup_installation_changed',
                  'installation identity cannot be replaced':'setup_installation_mismatch',
                  'installation is missing':'setup_installation_missing'}
# Where a website mounts its page-clearing endpoint unless its BOOKING_SITE_PURGE_URL says otherwise
# (`docs/contained-setup.md`, the host's protected values).
PURGE_PATH='/site/clear-pages'


@contextmanager
def maintenance_connection(dsn,installation):
    """The maintenance login, 082's one caller, as every team tool connects (verify-full TLS, channel binding, the
    declared host); only for the installation this process loaded."""
    from appointment_system.configuration import installation as configured
    if configured()!=installation.document:raise SetupError('setup_installation_mismatch')
    target=installation.document['database_targets'].get('maintenance')
    if target is None:raise SetupError('setup_target_invalid')
    import certifi,psycopg
    from appointment_system.connection import checked_config,StorageUnavailable
    try:
        config=checked_config(dsn,target['host'],purpose='maintenance')
        config.update(sslmode='verify-full',sslrootcert=certifi.where(),channel_binding='require',
                      connect_timeout=3,prepare_threshold=None,autocommit=True)
        connection=psycopg.connect(**config)
    except (StorageUnavailable,psycopg.Error):raise SetupError('setup_connection_unavailable') from None
    with connection:yield connection


def follow_list(old_origin,origin,aliases,purge_url=''):
    """Everything outside the database that names the website's address, each with its new value, in the order of
    `docs/change-of-address.md`. The page-clearing address keeps its path when it was on the old address."""
    path=purge_url[len(old_origin):] if purge_url.startswith(old_origin+'/') else PURGE_PATH
    hosts=', '.join(address.split('://',1)[1] for address in [origin,*aliases])
    return [
        'appointment-settings/project.json: rewritten by this command; commit it and publish the website again',
        'PUBLIC_READ_ORIGIN = '+origin,
        'SITE_URL = '+origin,
        'BOOKING_SITE_PURGE_URL = '+origin+path,
        "the worker's BOOKING_PUBLIC_ORIGIN = "+origin+': prepare the worker again (tools/install/worker.py) and publish '
        'it; booking follows once the worker has published the state with the new address',
        "Turnstile's hostnames: "+hosts,
        "Razorpay's webhook address: "+origin+'/api/webhooks/razorpay',
        "Resend's webhook address: "+origin+'/api/webhooks/resend',
        "Google's approval addresses: redirect "+origin+'/api/company/resources/callback, JavaScript origin '+origin,
        "MSG91's report webhook address (one for WhatsApp and SMS): "+origin+'/api/webhooks/msg91, with the same '
        'X-Booking-Webhook-Key header',
        'a new message pack with site = '+origin+', loaded with tools/messages.py load',
        'WhatsApp templates with a link button: the link on '+origin+', approved again',
        "the SMS registry's URL whitelist: "+hosts,
        'the old address forwards to the new: keep '+old_origin.split('://',1)[1]+" on the website's hosting; the "
        "website's own guard answers 308 to the same path on "+origin,
        "the room's record of this website: "+origin,
    ]


def _rewrite(path,origin,aliases):
    """The committed project file with only its address and aliases changed; False when it already has them."""
    return _rewrite_members(path,{'origin':origin,'aliases':aliases})


def _rewrite_members(path,members):
    """The committed project file with only these members changed; False when it already has them."""
    from appointment_system.serialization import decode
    path=Path(path);document=decode(path.read_bytes())
    if all(document.get(name)==value for name,value in members.items()):return False
    body=(json.dumps(dict(document,**members),indent=2,sort_keys=True,ensure_ascii=False)+'\n').encode('utf-8')
    descriptor,temporary=tempfile.mkstemp(prefix='.appointment-settings-',dir=path.parent)
    try:
        with os.fdopen(descriptor,'wb') as stream:
            stream.write(body);stream.flush();os.fsync(stream.fileno())
        os.replace(temporary,path)
    finally:Path(temporary).unlink(missing_ok=True)
    if path.read_bytes()!=body:raise SetupError('setup_project_file_unverified')
    return True


def change_address(connection,installation,project_file,origin,aliases,*,purge_url=''):
    """`change-address`: the Python twin first (`address_change`, the installer's own checks), then 082 on the
    maintenance login in one transaction, the page-clearing call after its commit (S16), then the project file."""
    import psycopg
    from psycopg.types.json import Jsonb
    from appointment_system import site_purge
    from appointment_system.address_change import address_change
    old=installation.document
    answer=address_change(old,old,origin,aliases)
    if answer in ADDRESS_REFUSALS:raise SetupError(ADDRESS_REFUSALS[answer])
    with connection.transaction():
        connection.execute("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'")
        try:
            result=connection.execute('SELECT appointment_system.operator_change_address(%s,%s,%s)',
                                      (Jsonb(old),origin,Jsonb(aliases))).fetchone()[0]
        except psycopg.Error as error:
            message=getattr(getattr(error,'diag',None),'message_primary',None)
            if message in ADDRESS_REFUSALS:raise SetupError(ADDRESS_REFUSALS[message]) from None
            raise
        revision=site_purge.pending(connection)
    site_purge.committed(revision)
    written=_rewrite(project_file,origin,aliases)
    return {'status':'address_changed' if result['changed'] else 'address_unchanged','changed':result['changed'],
            'origin':origin,'aliases':aliases,'project_file_written':written,
            'follow':follow_list(old['origin'],origin,aliases,purge_url)}


def main(argv=None,environment=None):
    parser=argparse.ArgumentParser(description='Configure this contained booking installation; secrets are never command arguments or printed.')
    parser.add_argument('action',choices=('install-schema','initialize','register-logins','enroll-company','bind-worker','connect-email','connect-person','connect-google','check','change-address'))
    parser.add_argument('--origin',help='change-address: the website\'s new address, https:// and the host only')
    parser.add_argument('--alias',action='append',default=[],help='change-address: another address of the same website (repeat for each)')
    parser.add_argument('--account',help='connect-email: the label of the sending account, as BOOKING_EMAIL_CONNECTION names it (account_id)')
    parser.add_argument('--key',help='connect-email: the label of the sending key (active_key_id), never the key itself')
    parser.add_argument('--person',help='connect-person, connect-google: the person\'s id in the settings; the addresses come from '+' and '.join(PERSON_VALUES)+', the Google entry from '+GOOGLE_VALUE)
    parser.add_argument('--reason',help='connect-person: why, kept with the booking switch\'s records (5-300 characters, no address)')
    parser.add_argument('--dry-run',action='store_true',help='connect-person, connect-google: check everything and change nothing')
    args=parser.parse_args(argv)
    address=args.action=='change-address'
    if address!=(args.origin is not None) or (args.alias and not address):
        parser.error('--origin (required) and --alias belong to change-address only')
    if any((label is not None)!=(args.action=='connect-email') for label in (args.account,args.key)):
        parser.error('--account and --key (both required) belong to connect-email only')
    connecting=args.action=='connect-person'
    one_person=connecting or args.action=='connect-google'
    if one_person!=(args.person is not None) or args.dry_run and not one_person or args.reason is not None and not connecting:
        parser.error('--person (required) and --dry-run belong to connect-person and connect-google only, --reason to connect-person')
    source=dict(os.environ if environment is None else environment)
    try:
        from appointment_system.runtime import operator_release
        from appointment_system.configuration import load
        from tools.install.package import DevelopmentHostingRefused
        # The strict check; D-116's value is refused wherever it is present (its relaxation ended with 2.0.0-rc.2).
        login='BOOKING_MAINTENANCE_DATABASE_URL' if address else 'BOOKING_MIGRATION_DATABASE_URL'
        urls=[source.get(login,'')]
        try:
            root,digest=operator_release(source);profile=load(root.parent/'appointment-settings/project.json')
        except DevelopmentHostingRefused:raise SetupError('setup_development_hosting_refused') from None
        except ValueMissing as missing:raise SetupError('setup_value_missing',value=missing.value) from None
        if not urls[0]:raise SetupError('setup_value_missing',value=login)
        # The page-clearing call (S16) after each committed change of the read; off unless both values are set.
        from appointment_system import site_purge
        site_purge.configure(source)
        if address:
            with maintenance_connection(urls[0],profile.installation) as connection:
                result=change_address(connection,profile.installation,root.parent/'appointment-settings/project.json',
                                      args.origin,args.alias,purge_url=source.get(site_purge.URL_NAME,''))
        else:
            from tools.install.connections import migration_connection
            # The hosting's sending connection, and a person's Google entry, are judged before any database is opened.
            email=google=None
            if args.action=='connect-email':email=declared_email(source.get(EMAIL_VALUE),args.account,args.key)
            elif connecting:
                if not all(source.get(name) for name in PERSON_VALUES):raise SetupError('setup_person_address_missing')
                # When this terminal holds the hosting's value too, the website must not start with another address for her.
                notice=source[PERSON_VALUES[0]]
                if person_emails(source).get(args.person,notice)!=notice:raise SetupError('setup_person_emails_differ')
            elif args.action=='connect-google':google=google_entry(source.get(GOOGLE_VALUE),profile.installation,args.person)
            elif args.action=='check' and source.get(EMAIL_VALUE):email=hosting_email(source[EMAIL_VALUE])
            with migration_connection(urls[0],profile.installation) as connection:
                if args.action=='install-schema':
                    target=profile.installation.document['database_targets']['migration']
                    actual=connection.execute('SELECT current_database(),session_user').fetchone()
                    if actual!=(target['database'],target['role']):raise SetupError('setup_target_invalid')
                    from appointment_system.migrate import apply
                    # A migration may recompute the read (S16): its stored revision before and after decides the clear.
                    before=stored_revision(connection) if site_purge.current() is not None else None
                    apply(connection);result={'status':'schema_verified'}
                    if site_purge.current() is not None:
                        after=stored_revision(connection)
                        if after!=before:site_purge.committed(after)
                elif args.action=='initialize':result=initialize(connection,profile.installation,profile.initial_business)
                elif args.action=='register-logins':result=register(connection,profile.installation)
                elif args.action=='bind-worker':result=bind_worker(connection,profile.installation,digest)
                elif args.action=='connect-email':result=connect_email(connection,profile.installation,email)
                elif connecting:
                    from tools.plug import ring
                    result=connect_person(connection,profile.installation,root.parent/'appointment-settings/project.json',args.person,
                        *(source[name] for name in PERSON_VALUES),reason=PERSON_REASON if args.reason is None else args.reason,dry_run=args.dry_run,ring=lambda:ring(source))
                elif args.action=='connect-google':result=connect_google(connection,profile.installation,args.person,google,dry_run=args.dry_run)
                elif args.action=='check':result=check(connection,profile.installation,digest,email)
                else:result=enroll(connection,profile.installation)
        print(json.dumps({'project':profile.installation.document['project_id'],'action':args.action,**result},sort_keys=True))
        return 1 if result['status']=='incomplete' else 0
    except (KeyboardInterrupt,EOFError):
        print('Setup cancelled.',file=sys.stderr);return 1
    except PersonEmailsRefused as error:
        print(json.dumps({'status':'failed','code':error.code,'message':str(error)}),file=sys.stderr);return 1
    except Exception as error:
        # Of any other failure only the name of the migration it stands in, when `migrate.apply` could tell it.
        file=getattr(error,'schema_file',None)
        code,facts=(str(error),error.facts) if isinstance(error,SetupError) else ('setup_failed',{'file':file} if file else {})
        print(json.dumps({'status':'failed','code':code,**facts}),file=sys.stderr);return 1


if __name__=='__main__':raise SystemExit(main())

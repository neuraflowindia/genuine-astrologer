"""One explicitly bound installation per process; no account discovery or fallback."""

from dataclasses import dataclass
import os
from pathlib import Path
from threading import Lock

from .errors import unavailable
from .serialization import decode
from .settings import BusinessSettings, Installation, canonical_business_contacts, email


@dataclass(frozen=True)
class Profile:
    installation: Installation
    initial_business: BusinessSettings

    def facts(self):
        return self.installation.document


_profile = None
_lock = Lock()
# RD-41 (chunk 02 plan section 9.1): the team's address leaves a website's committed project file; the protected
# hosting value carries it (on the team's computer, the operator store). The database keeps its own stored copy.
TEAM_EMAIL = "BOOKING_TEAM_EMAIL"
# 2.0.0-rc.3, the same for people: in either map a committed file holds this word in place of a person's address, and the
# protected value of the same name holds `{"<person id>": "<address>"}`.
PERSON_EMAILS = "BOOKING_PERSON_EMAILS"
PERSON_MAPS = ("resource_notifications", "resource_calendars")


class ValueMissing(ValueError):
    """A protected value this project file needs is not there. `value` is the value's name, never anything out of it."""

    def __init__(self, value, message):
        super().__init__(message)
        self.value = value


class PersonEmailsRefused(ValueError):
    """The project file and BOOKING_PERSON_EMAILS do not fit. The message names the value and the person's id in the file,
    never an address and nothing out of the value; `code` is what the set-up tool prints."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def person_emails(environment=None):
    """BOOKING_PERSON_EMAILS as `{person id: address}`; `{}` when it is absent or empty. Each address is judged only
    where the project file asks for it."""
    source = os.environ if environment is None else environment
    raw = source.get(PERSON_EMAILS)
    if not raw:
        return {}
    try:
        value = decode(raw)
    except ValueError:
        value = None
    if type(value) is not dict or any(type(address) is not str for address in value.values()):
        raise PersonEmailsRefused("setup_person_emails_invalid", PERSON_EMAILS
                                  + " must be a JSON object of person ids, each with that person's address.")
    return value


def _with_team(document, source):
    value = source.get(TEAM_EMAIL)
    if type(document.get("owners")) is not dict:
        return document
    owners = document["owners"]
    if "agency_email" in owners:
        if value and (type(owners["agency_email"]) is not str or value.lower() != owners["agency_email"].lower()):
            raise ValueError("The team address differs from the project file.")
        return document
    if not value:
        raise ValueMissing(TEAM_EMAIL, "The team address (BOOKING_TEAM_EMAIL) is required.")
    return dict(document, owners=dict(owners, agency_email=value))


def _person_address(person, written, known):
    """One entry of a map: the address the word stands for, or the entry itself, which the value may not contradict."""
    supplied = known.get(person)
    if written != PERSON_EMAILS:
        if supplied is not None and (type(written) is not str or supplied.lower() != written.lower()):
            raise PersonEmailsRefused("setup_person_emails_differ",
                                      f'{PERSON_EMAILS} names another address for "{person}" than the project file.')
        return written
    if supplied is None:
        raise PersonEmailsRefused("setup_person_emails_missing",
                                  f'The address of "{person}" is required in {PERSON_EMAILS}.')
    try:
        plain = email(supplied) == supplied
    except ValueError:
        plain = False
    if not plain:
        raise PersonEmailsRefused("setup_person_emails_invalid",
                                  f'The address of "{person}" in {PERSON_EMAILS} is not a plain address in small letters.')
    return supplied


def _with_people(document, source):
    known = person_emails(source)
    maps = {name: {person: _person_address(person, written, known) for person, written in document[name].items()}
            for name in PERSON_MAPS if type(document.get(name)) is dict}
    return document if all(document[name] == value for name, value in maps.items()) else dict(document, **maps)


def with_private_addresses(document, environment=None):
    """The project document as the installation declares it, with the addresses a committed file leaves out, before parsing
    (`Installation.parse` is unchanged): `owners.agency_email` from BOOKING_TEAM_EMAIL when the file has none, and each
    person's address from BOOKING_PERSON_EMAILS where a map holds that word. A file that still names an address (one not
    moved yet) is used as it is, and a hosting value that differs from it refuses. Every tool that connects then
    compares the whole document with the database's stored copy (`tools/setup.py` `installed`, the migration
    login's connection in `tools/install/connections.py`, `tools/install/move.py`), so a wrong value stops there."""
    source = os.environ if environment is None else environment
    if type(document) is not dict:
        return document
    return _with_people(_with_team(document, source), source)


# The loader's name in 2.0.0-rc.1 and rc.2, kept for callers outside the package: the same loader, so no caller can meet
# the word unreplaced.
with_team_email = with_private_addresses


def configure(installation, initial_business):
    """Called by the contained host wrapper before importing provider composition.

    A process never switches installations. Business changes are read from the
    database, not by modifying this bootstrap snapshot or hot-reloading files.
    """
    # G2 (gains section 4, CR-M9): a loader; the database's settings_provider_valid still judges every save. Chunk 03
    # (plan section 8.1): the hosted application serves format 3 alone, so a version 1 or 2 document is refused here
    # (`BusinessSettings.parse`'s `settings_version_not_supported`); the move reads a 1.x website's document only
    # through its converter (`tools/format3/legacy.py`, MR-10). The installation parser has already checked the
    # calendar map's form and that each address is her notification address; who may have a calendar is judged only
    # by the database, against the saved document, so a provider added after installation never stops the process (D17).
    incoming = Profile(Installation.parse(installation),
                       BusinessSettings.parse(canonical_business_contacts(initial_business), allow_default=True))
    global _profile
    with _lock:
        if _profile is not None and _profile != incoming:
            raise ValueError("An installation change requires a fresh process.")
        _profile = incoming
    return incoming


def load(project_file, environment=None):
    path = Path(project_file)
    business = path.with_name("business-settings.json")
    if (path.is_symlink() or business.is_symlink() or not path.is_file()
            or not business.is_file() or path.stat().st_size > 131072
            or business.stat().st_size > 131072):
        raise ValueError("Explicit project settings are required.")
    return configure(with_private_addresses(decode(path.read_bytes()), environment), decode(business.read_bytes()))


def profile():
    if _profile is None:
        raise unavailable()
    return _profile


def installation():
    return profile().facts()


def business():
    """Bootstrap/migration facts only. Scheduling always reads current SQL policy."""
    return profile().initial_business.document


def origin():
    return installation()["origin"]


def label():
    return installation()["label"]


def project_id():
    return installation()["project_id"]


def owners():
    declared = installation()["owners"]
    return {"client": declared["client_email"], "agency": declared["agency_email"]}


def sender():
    return installation()["sender"]


def worker_origin():
    return installation()["worker"]["origin"]

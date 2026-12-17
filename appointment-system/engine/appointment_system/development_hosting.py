"""D-116's one named relaxation: `BOOKING_DEVELOPMENT_HOSTING` (the first installation's session 2.3, plan §4.3 item 1, §5).

A development build (`2.0.0-dev.N`) is never installed, hosted or run against a real database
(`tools/install/package.py` `verify()`). For one named installation, and only while this package's line
is the development line, one protected value lets exactly two kinds of caller accept it:

- Rule 1, the hosted entries (`api/index.py`, `api/public-read.py`, `api/openings.py`): the value
  equals this installation's manifest (its installation id, its origin, and the one database host
  every declared target names), the process runs on Vercel's production environment (`VERCEL=1`,
  `VERCEL_ENV=production`) and the installation's environment is `production`. Checked once per
  process, at load (there is no request then); each request's host is still refused with 421
  unless it is the origin's (`hosting.CanonicalHost`, `public_read.PublicRead`).
- Rule 2, the operator tools on this computer (`tools/setup.py`, `tools/initialize_profiles.py`,
  `tools/install/host.py` prepare, `tools/install/source.py`, `tools/install/package.py` install):
  the value comes only from the process environment, equals the manifest of the named project file,
  and every connection the tool opens names the declared database host.

The value is a JSON object of at most 1024 bytes with exactly `installation_id`, `origin`,
`database_host` and `until` (the string `sealed-release`). A sealed release refuses it, and so does a
sealed line (`tools/install/package.LINE` no longer `'development'`, plan chunk 07 section 6.8, RD-72),
whatever copy it is asked about: whenever the value is present, a hosted entry fails closed (503),
an operator tool exits refused and the installer installs nothing, so the relaxation cannot outlive
the development line and a sealed toolset never installs or hosts a development build. Every other
caller of `verify()` and of `runtime.contained_release()` is unchanged and refuses a development
build as before.

Standard library only (and, for rule 2's connection check, psycopg's own address parser): the
hosted check runs before the copy is verified.
"""
import json
import re
from pathlib import Path

NAME = 'BOOKING_DEVELOPMENT_HOSTING'
KEYS = frozenset(('installation_id', 'origin', 'database_host', 'until'))
UNTIL = 'sealed-release'
LIMIT = 1024
PROJECT_LIMIT = 131072
MANIFEST_LIMIT = 1024 * 1024


class DevelopmentHostingRefused(ValueError):
    """The value is present where it is never accepted: a sealed release, or not this installation."""


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate field.')
        result[key] = value
    return result


def _no_constant(_):
    raise ValueError('Invalid number.')


def parsed(value):
    """The value's four fields when it is exactly the agreed shape, else None."""
    if type(value) is not str or not value:
        return None
    try:
        if len(value.encode('utf-8')) > LIMIT:
            return None
        document = json.loads(value, object_pairs_hook=_unique, parse_constant=_no_constant)
    except (ValueError, UnicodeError, RecursionError):
        return None
    if (type(document) is not dict or set(document) != KEYS
            or any(type(document[key]) is not str or not document[key] for key in KEYS)
            or document['until'] != UNTIL):
        return None
    return document


def release_name(root):
    """The `release` named by this copy's own manifest, or None when it cannot be read."""
    path = Path(root) / 'release.json'
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MANIFEST_LIMIT:
            return None
        name = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=_unique,
                          parse_constant=_no_constant).get('release')
    except (OSError, ValueError, UnicodeError, RecursionError, AttributeError):
        return None
    return name if type(name) is str else None


def line_sealed():
    """True once this package's own line is sealed (`tools/install/package.LINE` is not `'development'`): from
    then on the value is refused wherever it is present, for any copy (plan chunk 07 section 6.8)."""
    from tools.install import package
    return package.LINE != 'development'


def development_release(root):
    """True only for a copy whose manifest names a development build; anything else counts as sealed."""
    from tools.install.package import DEVELOPMENT
    name = release_name(root)
    return name is not None and re.fullmatch(DEVELOPMENT, name) is not None


def project_facts(project_file):
    """The installation document exactly as written (the strict parser runs once the copy is verified)."""
    path = Path(project_file)
    try:
        if (any(item.is_symlink() for item in (path, *path.parents)) or not path.is_file()
                or path.stat().st_size > PROJECT_LIMIT):
            raise ValueError()
        document = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=_unique,
                              parse_constant=_no_constant)
    except (OSError, ValueError, UnicodeError, RecursionError):
        raise DevelopmentHostingRefused('The named project settings are required.') from None
    if type(document) is not dict:
        raise DevelopmentHostingRefused('The named project settings are required.')
    return document


def matches(value, facts):
    """The value names this installation: its id, its origin, and the one host of every database target."""
    targets = facts.get('database_targets') if type(facts) is dict else None
    return (type(value) is dict and type(targets) is dict and bool(targets)
            and facts.get('installation_id') == value.get('installation_id')
            and facts.get('origin') == value.get('origin')
            and all(type(target) is dict and target.get('host') == value.get('database_host')
                    for target in targets.values()))


def hosted_allowed(root, facts, environment):
    """Rule 1: the hosted entries, once per process at load."""
    value = parsed(environment.get(NAME))
    return (value is not None and not line_sealed() and development_release(root) and matches(value, facts)
            and environment.get('VERCEL') == '1' and environment.get('VERCEL_ENV') == 'production'
            and type(facts) is dict and facts.get('environment') == 'production')


def connection_host(url):
    """The host a connection string names, by psycopg's own parser (the one `connection.checked_config` uses)."""
    if type(url) is not str or not url:
        return None
    try:
        from psycopg.conninfo import conninfo_to_dict
        host = conninfo_to_dict(url).get('host')
    except Exception:
        return None
    return host if type(host) is str else None


def operator_allowed(root, facts, value, urls):
    """Rule 2: an operator tool on this computer, for the named project file and every connection it opens."""
    document = parsed(value)
    if document is None or line_sealed() or not development_release(root) or not matches(document, facts):
        return False
    return all(connection_host(url) == document['database_host'] for url in tuple(urls))


def refuse_sealed(root, present):
    """Any sealed release, and any copy on a sealed line, refuses the value outright (rules 1 and 2)."""
    if present and (line_sealed() or not development_release(root)):
        raise DevelopmentHostingRefused('A sealed release refuses development hosting.')


def operator_development(root, project_file, value, urls=(), *, installation_id=None):
    """Rule 2 for one tool: False when the value is absent (the strict check, as before), True when it is
    accepted; refused when it is present but a sealed line, a sealed release, another installation, another
    origin, another host or (for the installer) another installation id."""
    if value is None:
        return False
    refuse_sealed(root, True)
    document = parsed(value)
    if (document is None or not operator_allowed(root, project_facts(project_file), value, urls)
            or (installation_id is not None and document['installation_id'] != installation_id)):
        raise DevelopmentHostingRefused('Development hosting does not match this installation.')
    return True

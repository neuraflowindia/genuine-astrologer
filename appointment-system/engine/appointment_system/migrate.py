"""Checksum-tracked, atomic schema installation with declared migration authority.

No migration runs on import or during a customer request. Production application
roles must never have this schema-creation authority.
"""

import hashlib
import os
from pathlib import Path

import psycopg
from .connection import StorageUnavailable, checked_config
from .errors import Rejected

MIGRATIONS = Path(__file__).with_name('migrations')
LOCK_ID = 4004001


def migration_sources():
    paths=sorted(MIGRATIONS.glob('[0-9][0-9][0-9]_*.sql'))
    if not paths or any(path.is_symlink() for path in paths):
        raise ValueError('Installed schema definitions are required.')
    sources=[]
    for path in paths:
        content=path.read_bytes()
        sources.append((path.name,content.decode('utf-8'),hashlib.sha256(content).hexdigest()))
    return sources


def failing_file(missing, position):
    """The file of a failing statement inside the joined text of `apply`, or None where the database gave no place (a
    statement that ran and then failed, such as one that waited too long for a lock, has none). PostgreSQL counts
    characters from 1."""
    offset = int(position or 0)
    for name, sql, _ in missing:
        if 0 < offset <= len(sql) + 1:
            return name
        offset -= len(sql) + 1
    return None


def apply(connection):
    """One transaction owns all DDL and bookkeeping, including first bootstrap.

    Every missing file goes in one message, in order, and its bookkeeping in the next. A file that changes a table keeps
    it locked until the commit, and a website in use waits at that lock for two seconds at most: with a message for each
    file and each row, a database a fifth of a second away stayed locked for longer than that. The limits below count for
    each statement on its own, however many one message holds (PostgreSQL 13 and later).
    """
    with connection.transaction():
        connection.execute("SET LOCAL lock_timeout='2s'")
        connection.execute("SET LOCAL statement_timeout='30s'")
        connection.execute('SELECT pg_advisory_xact_lock(%s)', (LOCK_ID,))
        exists = connection.execute("SELECT to_regclass('appointment_system.schema_migrations')").fetchone()[0]
        applied = dict(connection.execute('SELECT version, sha256 FROM appointment_system.schema_migrations').fetchall()) if exists else {}
        sources = migration_sources()
        if set(applied) - {name for name, _, _ in sources}:
            raise ValueError('Database has migrations unknown to this application')
        missing = [source for source in sources if source[0] not in applied]
        for name, _, digest in sources:
            if applied.get(name, digest) != digest:
                raise ValueError('Applied migration checksum changed: ' + name)
        if missing:
            # One text for all of them, so every file ends with a `;` of its own (`tests/test_migrate_files.py`).
            try:
                connection.execute('\n'.join(sql for _, sql, _ in missing))
            except psycopg.Error as error:
                # Only the file's name: a statement's text and its values never leave this module.
                error.schema_file = failing_file(missing, error.diag.statement_position)
                raise
            connection.execute('INSERT INTO appointment_system.schema_migrations(version,sha256) SELECT * FROM unnest(%s::text[],%s::text[])',
                               ([name for name, _, _ in missing], [digest for _, _, digest in missing]))


def main():
    # Same independently contained release/settings binding as the serving host.
    try:
        from .runtime import contained_release
        from .configuration import load,installation
        import certifi
        root,_=contained_release();load(root.parent/'appointment-settings/project.json')
        target=installation()['database_targets']['migration']
        config=checked_config(os.environ.get('BOOKING_MIGRATION_DATABASE_URL',''),target['host'],purpose='migration')
        config.update(sslmode='verify-full',sslrootcert=certifi.where(),channel_binding='require',connect_timeout=3)
        with psycopg.connect(**config,autocommit=True) as connection:
            apply(connection)
    except (psycopg.Error,KeyError,ValueError,Rejected,StorageUnavailable) as error:
        # Connection strings and SQL values must not enter output/error logs.
        file=getattr(error,'schema_file',None)
        raise SystemExit('Schema installation failed'+(' in '+file if file else '')
                         +'. Verify this project target, migration permissions and release checksums.') from None
    print('This project schema is verified and installed.')


if __name__ == '__main__':
    main()

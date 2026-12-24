"""The functions that list a person's starts as they were before 086 (each one's last definition in 001-084), copied into a
schema of their own, so a test can put the same question to both and compare the answers."""
from pathlib import Path

from tools.checks.sql_target import literal
from .migration_checks import functions

MIGRATIONS = Path(__file__).resolve().parents[1] / 'engine' / 'appointment_system' / 'migrations'
BEFORE = ('provider_timing', 'schedule_starts_from_windows', 'provider_day_starts', 'weekly_windows_valid', 'provider_windows',
          'resource_schedule_starts')
SCHEMA = 'schedule_before_086'


def before_086():
    """CREATE statements of BEFORE in SCHEMA, calling each other there."""
    made = {}
    for path in sorted(MIGRATIONS.glob('[0-9][0-9][0-9]_*.sql')):
        if path.name < '085':
            made |= {name: found[-1] for name, found in functions(path.read_text()).items() if name in BEFORE}
    statements = []
    for name in BEFORE:
        text = made[name]
        for other in BEFORE:
            text = text.replace('appointment_system.' + other + '(', SCHEMA + '.' + other + '(')
        statements.append(text + ';')
    return statements


class BeforeMixin:
    """For a test class of the fixtures in `sql_settings_v3`: the older functions stand in SCHEMA while it runs."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.db.sql('DROP SCHEMA IF EXISTS ' + SCHEMA + ' CASCADE;CREATE SCHEMA ' + SCHEMA + ';SET check_function_bodies=off;' +
                   ''.join(before_086()))
        cls.addClassCleanup(cls.db.sql, 'DROP SCHEMA IF EXISTS ' + SCHEMA + ' CASCADE;')

    def same(self, question, cases):
        """`question` is SQL with AT for the schema's name, over the rows of `cases` (`c`, one jsonb each): the number of
        answers compared, after proving that not one differs (the first that does is shown)."""
        text = "coalesce((" + question + ")::text,'none')"
        answer = self.db.value('WITH pairs AS MATERIALIZED (SELECT c.value AS c,' + text.replace('AT.', 'appointment_system.') + ' AS now,' +
                               text.replace('AT.', SCHEMA + '.') + ' AS before FROM jsonb_array_elements(' + literal(cases) + '::jsonb) c)'
                               " SELECT jsonb_build_object('cases',count(*),'answers',count(DISTINCT now),'differs',"
                               'count(*) FILTER (WHERE now IS DISTINCT FROM before),'
                               "'first',(array_agg(jsonb_build_array(c,now,before)) FILTER (WHERE now IS DISTINCT FROM before))[1]) FROM pairs;")
        self.assertEqual((answer['differs'], answer['cases']), (0, len(cases)), answer['first'])
        return answer

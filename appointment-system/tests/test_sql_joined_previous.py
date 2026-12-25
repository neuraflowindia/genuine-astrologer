"""Nothing new for the others: one older website, walked the same way in 2.0.0-rc.2 and in this release
(`joined_walk.py`), whose answers must be the same: the public read, the free times, the checkout and its refusals, "My
booking", every action of the plug it uses, as the master, the owner and two advisers, and every email with its files. Only
`plug.hello` may say more: its `features`, by which the room knows this release. And one thing is less: the part of the money
given back in the walk was the same "Payment to check" twice, and is one email now (091). A payment to check also names its
payment and what of it was paid and went back (093).
Then the same with a database that 2.0.0-rc.2 filled and this release's migrations brought up.

Runs only when asked, because it takes about twenty minutes and starts its target afresh several times:
`BOOKING_JOINED_PREVIOUS_TARGET` names an owned target for this module alone, never the one of `BOOKING_SQL_TEST_TARGET`.
2.0.0-rc.2 stands beside this release and is only read."""
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
PREVIOUS = ROOT.parent / '2.0.0-rc.2'
TARGET = os.environ.get('BOOKING_JOINED_PREVIOUS_TARGET')


def differences(old, new, at=''):
    """Every place where two answers differ, by its path."""
    if type(old) is dict and type(new) is dict:
        return [line for name in sorted(old.keys() | new.keys())
                for line in (differences(old[name], new[name], at + '/' + name) if name in old and name in new
                             else [at + '/' + name + (' only before' if name in old else ' only now')])]
    if type(old) is list and type(new) is list:
        if len(old) == len(new):
            return [line for place, pair in enumerate(zip(old, new)) for line in differences(*pair, at + '/' + str(place))]
        return [f'{at} {when}: {str(item)[:300]}' for when, here, there in (('only before', old, new), ('only now', new, old))
                for item in here if item not in there] or [f'{at}: {len(old)} | {len(new)}']
    return [] if old == new else [f'{at}: {str(old)[:160]} | {str(new)[:160]}']


MONEY = {'payment_id', 'paid_paise', 'returned_paise', 'paid_at'}


def before_093(answer):
    """The answer without what 093 adds to a payment case."""
    if type(answer) is dict:
        return {name: before_093(value) for name, value in answer.items() if not (MONEY <= answer.keys() and name in MONEY)}
    return [before_093(item) for item in answer] if type(answer) is list else answer


@unittest.skipUnless(TARGET and (PREVIOUS / 'release.json').is_file(), 'An owned target of its own and 2.0.0-rc.2 beside this one are required.')
class Previous(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        if TARGET == os.environ.get('BOOKING_SQL_TEST_TARGET'):
            raise AssertionError('This module starts its target afresh: name another one.')
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.folder, cls.first = Path(folder.name), str(datetime.now(ZoneInfo('Asia/Kolkata')).date())
        cls.database(PREVIOUS, '--reset')
        cls.old = {part: cls.walk(PREVIOUS, part, 'old') for part in ('book', 'after')}

    @classmethod
    def run_in(cls, release, *command, seconds):
        environment = os.environ | {'PYTHONPATH': '.' + os.pathsep + 'engine', 'PYTHONDONTWRITEBYTECODE': '1', 'BOOKING_SQL_TEST_TARGET': TARGET}
        done = subprocess.run([sys.executable, '-W', 'ignore', *command], cwd=release, env=environment, capture_output=True, text=True, timeout=seconds)
        if done.returncode:
            raise AssertionError(' '.join(command[:3]) + ' in ' + release.name + ':\n' + done.stderr[-4000:])

    @classmethod
    def database(cls, release, *options):
        """The target with this release's migrations: started afresh, or brought up from where it stands."""
        cls.run_in(release, '-m', 'tools.checks.sql_target', TARGET, '--native-socket', *options, seconds=300)

    @classmethod
    def walk(cls, release, part, name):
        """One half of the walk with the older release's starting words; its answers."""
        answers = cls.folder / f'{part}-{name}.json'
        cls.run_in(release, str(ROOT / 'tests/joined_walk.py'), part, str(cls.folder / f'state-{name}.json'), str(answers),
                   str(PREVIOUS / 'tools/format3/default-words.json'), cls.first, seconds=900)
        return json.loads(answers.read_text())

    def the_same(self, part, now):
        """This release's half of the walk against the older one's."""
        before, told = self.old[part], []
        self.assertGreater(len(before), 100)
        for name in sorted(before.keys() | now.keys()):
            pair = before.get(name), now.get(name)
            if ' plug.hello' in name:
                self.assertLess(*(set(answer['body']['features']) for answer in pair), name)
                pair = [answer | {'body': {key: value for key, value in answer['body'].items() if key != 'features'}} for answer in pair]
            if ' payments.list' in name or ' site.state' in name:
                pair = pair[0], before_093(pair[1])
            if name == 'letters cancelled twice':
                self.assertEqual(pair, (1, 0), 'one refund, one letter')
                continue
            told += differences(*pair, name)
        self.assertEqual(told, [])

    def test_the_same_website_in_both_releases(self):
        self.database(ROOT, '--reset')
        for part in ('book', 'after'):
            self.the_same(part, self.walk(ROOT, part, 'new'))

    def test_a_database_this_release_brought_up(self):
        """The older release books, the migrations run, and this release goes on with the same people and bookings."""
        self.database(PREVIOUS, '--reset')
        self.walk(PREVIOUS, 'book', 'moved')
        self.database(ROOT)
        self.the_same('after', self.walk(ROOT, 'after', 'moved'))


if __name__ == '__main__':
    unittest.main()

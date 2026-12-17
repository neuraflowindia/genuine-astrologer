"""AR-1 (session 07 attack, plan chunk 07 §6.8): once this line is sealed, D-116's value must be refused everywhere.

Today D-116's relaxation (`appointment_system/development_hosting.py`) decides "sealed or not" only from the release
name of the copy it is asked about. A sealed toolset (`tools/install/package.LINE` no longer `'development'`) therefore
still accepts `BOOKING_DEVELOPMENT_HOSTING` for any development build it is pointed at: the installer's rule 2
(`operator_development`, used by `tools/install/host.py` prepare, the installer and the set-up tools) and the hosted
entries' rule 1 (`hosted_allowed`). §6.8: "when `package.LINE` is not 'development', `development_install` and every
hosted entry refuse whenever the value is present, and the sealed installer never installs a development build."
Patched here exactly as §6.8 says the proof patches it. No network, no database; all invented.
"""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools.install import package
from appointment_system import development_hosting as dh

RELEASE = Path(__file__).resolve().parents[1]
FACTS = {'installation_id': '5d1f0c2a-7b3e-4c4d-9e8f-0a1b2c3d4e5f', 'origin': 'https://www.example.com',
         'environment': 'production', 'database_targets': {'web': {'host': 'db.example.com'}}}
VALUE = json.dumps({'installation_id': FACTS['installation_id'], 'origin': FACTS['origin'],
                    'database_host': 'db.example.com', 'until': 'sealed-release'})
HOSTED = {dh.NAME: VALUE, 'VERCEL': '1', 'VERCEL_ENV': 'production'}


class SealedLine(unittest.TestCase):
    def setUp(self):
        name = dh.release_name(RELEASE)
        if name is None or not dh.development_release(RELEASE):
            self.skipTest('this copy is not a development build')
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name) / 'project.json'
        self.project.write_text(json.dumps(FACTS))

    def test_the_sealed_installer_refuses_the_value_for_a_development_build(self):
        with patch.object(package, 'LINE', 'sealed'):
            try:
                accepted = dh.operator_development(RELEASE, self.project, VALUE)
            except dh.DevelopmentHostingRefused:
                return
        self.assertFalse(accepted, 'a sealed toolset accepted development hosting')

    def test_a_sealed_line_s_hosted_entries_refuse_the_value(self):
        with patch.object(package, 'LINE', 'sealed'):
            try:
                accepted = dh.hosted_allowed(RELEASE, FACTS, HOSTED)
            except dh.DevelopmentHostingRefused:
                return
        self.assertFalse(accepted, 'a sealed line hosted a development build')

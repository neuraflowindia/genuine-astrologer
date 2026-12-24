"""Exercise the distributed installer commands against disposable project folders."""
from contextlib import redirect_stdout,redirect_stderr
from io import StringIO
import json
import runpy
import sys
import unittest
from unittest.mock import patch
from tools.install import package
from . import test_package as fixtures

class PackageCommandBoundaries(unittest.TestCase):
 setUp=fixtures.PackageTests.setUp
 def command(self,*args):
  output=StringIO()
  with patch.object(sys,'argv',['package',*map(str,args)]),redirect_stdout(output):
   runpy.run_module('tools.install.package',run_name='__main__')
  return json.loads(output.getvalue())
 def test_build_verify_install_and_identical_commands_preserve_project_binding(self):
  # The command line seals only development builds while the line is `'development'`; the test seals its copy directly.
  development=self.command('build',self.source,'--release','2.0.0-dev.1');self.assertNotIn('files',development)
  self.assertEqual(self.command('verify',self.source,'--development'),development)
  release=package.build(self.source,release='2.0.0-rc.1',test_copy=True);release.pop('files')
  self.assertEqual(self.command('verify',self.source),release)
  installed=self.command('install',self.source,'--target',self.target,'--expected-root',self.target,'--installation-id',self.options['installation_id'],'--project-id',self.options['project_id'])
  self.assertEqual(installed['status'],'installed')
  same=self.command('identical',self.source,'--target',self.target/'appointment-system');self.assertEqual(same['content_digest'],release['content_digest'])
 def test_every_refusal_is_one_line_and_no_traceback(self):
  # 2.0.0-rc.3: a wrong project id used to end in a traceback, whose last line alone said why.
  package.build(self.source,release='2.0.0-rc.1',test_copy=True)
  identity=('--expected-root',self.target,'--installation-id',self.options['installation_id'])
  cases=((('install',self.source,'--target',self.target,*identity,'--project-id','another-project'),
          'Installation refused. Target project settings differ from the intended installation.'),
         (('upgrade',self.source,'--target',self.target,*identity,'--project-id',self.options['project_id']),
          'Installation refused. Cannot upgrade a missing package.'),
         (('verify',self.source/'engine'),'Package refused. Release manifest is required.'),
         (('build',self.source,'--release','no release'),'Package refused. Invalid release name.'))
  for arguments,words in cases:
   with self.subTest(arguments[0]):
    with self.assertRaises(SystemExit) as stopped:self.command(*arguments)
    self.assertEqual(stopped.exception.code,words);self.assertIsNone(stopped.exception.__cause__)
    self.assertTrue(stopped.exception.__suppress_context__)
 def test_upgrade_command_retains_previous_package_and_missing_target_is_refused(self):
  self.command('install',self.source,'--target',self.target,'--expected-root',self.target,'--installation-id',self.options['installation_id'],'--project-id',self.options['project_id'])
  (self.source/'engine/appointment_system/application.py').write_text('VALUE=2\n');package.build(self.source,release='2.0.0-rc.2',test_copy=True)
  result=self.command('upgrade',self.source,'--target',self.target,'--expected-root',self.target,'--installation-id',self.options['installation_id'],'--project-id',self.options['project_id'])
  self.assertEqual(package.verify(self.target/result['rollback']),self.release)
  with redirect_stderr(StringIO()),self.assertRaises(SystemExit) as error:self.command('install',self.source)
  self.assertEqual(error.exception.code,2)

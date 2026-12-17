"""Plan chunk 07 section 6.8 (RD-72; the outsider's M-2): once this package's line is sealed (`tools/install/package.LINE`
is no longer `'development'`), D-116's value is refused wherever it is present, for any copy: the two rules
(`development_hosting`), every hosted entry (`runtime.hosted_binding`, `recheck_hosted`), the set-up tools
(`runtime.operator_release`, `recheck_operator`), the hosting preparation (`host.development_hosting`) and the installer
(`package.development_install`, `install`), which then never installs a development build.

Each test patches `package.LINE` to `'sealed'` exactly as the seal will set it, on a copy that is still a development
build. The control flips only `LINE` back and sees the same call accepted; the deliberate break keeps `LINE` sealed but
removes the guard (`line_sealed` patched to answer False) and sees the value accepted again, so the refusals above come
from the guard and nothing else. No network, no database; every identity, host and value is invented.
"""
import unittest
from unittest import mock

from appointment_system import development_hosting as dh
from appointment_system import runtime
from tools.install import host, package
from .test_owed_panel_development_hosting import HOST, PRODUCTION, Layout, facts, value
from .test_owed_panel_operator import PackageRuleTwo

URL = 'postgresql://owner@' + HOST + '/postgres'


def sealed_line():
    return mock.patch.object(package, 'LINE', 'sealed')


class Rules(unittest.TestCase):
    def setUp(self):
        self.layout = Layout(self)
        self.hosted = {dh.NAME: value(), **PRODUCTION}

    def test_the_line_is_read_where_it_is_kept(self):
        self.assertIs(dh.line_sealed(), package.LINE != 'development')
        with sealed_line():
            self.assertIs(dh.line_sealed(), True)
        with mock.patch.object(package, 'LINE', 'development'):
            self.assertIs(dh.line_sealed(), False)

    def test_a_sealed_line_refuses_the_value_for_a_development_build_in_both_rules(self):
        self.assertTrue(dh.development_release(self.layout.root))
        with sealed_line():
            self.assertFalse(dh.hosted_allowed(self.layout.root, facts(), self.hosted))
            self.assertFalse(dh.operator_allowed(self.layout.root, facts(), value(), [URL]))
            with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed release'):
                dh.refuse_sealed(self.layout.root, True)
            with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed release'):
                dh.operator_development(self.layout.root, self.layout.file, value(), [URL])
            # Without the value nothing changes: the strict check, as before.
            self.assertIsNone(dh.refuse_sealed(self.layout.root, False))
            self.assertIs(dh.operator_development(self.layout.root, self.layout.file, None), False)

    def test_the_control_the_development_line_accepts_the_same_calls(self):
        with mock.patch.object(package, 'LINE', 'development'):
            self.assertTrue(dh.hosted_allowed(self.layout.root, facts(), self.hosted))
            self.assertTrue(dh.operator_allowed(self.layout.root, facts(), value(), [URL]))
            self.assertIsNone(dh.refuse_sealed(self.layout.root, True))
            self.assertIs(dh.operator_development(self.layout.root, self.layout.file, value(), [URL]), True)

    def test_the_deliberate_break_without_the_guard_a_sealed_line_accepts_again(self):
        with sealed_line(), mock.patch.object(dh, 'line_sealed', return_value=False):
            self.assertTrue(dh.hosted_allowed(self.layout.root, facts(), self.hosted))
            self.assertIs(dh.operator_development(self.layout.root, self.layout.file, value(), [URL]), True)


class Entries(unittest.TestCase):
    """The hosted entries and the set-up tools (`runtime.py`), the release root moved to a project folder."""

    def setUp(self):
        self.layout = Layout(self)
        self.verify = mock.Mock(return_value={'content_digest': 'd' * 64})
        for target, replacement in (('appointment_system.runtime._package_root', lambda: self.layout.root),
                                    ('tools.install.package.verify', self.verify)):
            patcher = mock.patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        runtime._hosted.cache_clear()
        self.addCleanup(runtime._hosted.cache_clear)

    def test_every_hosted_entry_and_set_up_tool_refuses_before_verifying(self):
        hosted = {dh.NAME: value(), **PRODUCTION}
        with sealed_line():
            with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed release'):
                runtime.hosted_binding(self.layout.file, hosted)
            with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed release'):
                runtime.operator_release(value(), [URL])
            with self.assertRaises(dh.DevelopmentHostingRefused):
                runtime.recheck_hosted(self.layout.root, facts(), hosted)
            with self.assertRaises(dh.DevelopmentHostingRefused):
                runtime.recheck_operator(value(), facts(), [URL])
            self.verify.assert_not_called()
            self.assertEqual(runtime._hosted.cache_info().currsize, 0)
            # Without the value the entry is the strict check, as before.
            self.assertEqual(runtime.hosted_binding(self.layout.file, dict(PRODUCTION)), (self.layout.root, 'd' * 64, False))
        with mock.patch.object(package, 'LINE', 'development'):
            self.assertEqual(runtime.hosted_binding(self.layout.file, hosted), (self.layout.root, 'd' * 64, True))

    def test_the_hosting_preparation_refuses(self):
        environment = {dh.NAME: value()}
        with sealed_line(), self.assertRaisesRegex(package.PackageError, 'sealed release'):
            host.development_hosting(self.layout.project, environment)
        with mock.patch.object(package, 'LINE', 'development'):
            self.assertIs(host.development_hosting(self.layout.project, environment), True)


class Installer(unittest.TestCase):
    """`install()` on a real (small) development build and a real Git target (`test_owed_panel_operator`'s fixture)."""

    setUp = PackageRuleTwo.setUp
    install = PackageRuleTwo.install
    installed = PackageRuleTwo.installed

    def test_the_sealed_installer_never_installs_a_development_build(self):
        with sealed_line():
            with self.assertRaisesRegex(package.PackageError, 'sealed release'):
                package.development_install(self.source, self.target, self.target, self.identity['installation_id'],
                                            {dh.NAME: self.value})
            for environment in ({dh.NAME: self.value}, {}):
                with self.subTest(environment=environment), self.assertRaises(package.PackageError):
                    self.install(environment)
            self.assertFalse(self.installed())
            self.assertFalse((self.target / package.INTENT).exists())
        with mock.patch.object(package, 'LINE', 'development'):
            self.assertEqual(self.install({dh.NAME: self.value})['status'], 'installed')


if __name__ == '__main__':
    unittest.main()

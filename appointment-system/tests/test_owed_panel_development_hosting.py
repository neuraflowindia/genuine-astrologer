"""Tests owed by the booking panel register (BP F1, F2 and K6's seal tripwire; chunk 03, lane T2). No database.

F1: every branch of `development_hosting.py` (`parsed`, `release_name`, `development_release`, `project_facts`,
`matches`, `hosted_allowed`, `connection_host`, `operator_allowed`, `refuse_sealed`, `operator_development`): the
probes' p1 and p2 matrices as unit tests. F2: `runtime.py`'s `hosted_binding` cache and refusals, `operator_release`
and `recheck_operator`, `recheck_hosted`, and `create_application` wrapping the page-clearing call only when it is
configured. K6 (review (b)): the seal tripwire for `runtime.py` names exactly the two accepting callers.
Every identity, host and value is invented.
"""
import ast
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from appointment_system import development_hosting as dh
from appointment_system import runtime, site_purge
from tools.install import package
from .fixtures import installation

RELEASE = Path(__file__).resolve().parents[1]
DEVELOPMENT = '2.0.0-dev.4'
SEALED = '2.0.0-rc.2'
HOST = 'db.example.test'
PRODUCTION = {'VERCEL': '1', 'VERCEL_ENV': 'production'}


def development_line():
    """The development line D-116's rules belong to (RD-72); a sealed line refuses the value outright."""
    return mock.patch.object(package, 'LINE', 'development')


# RD-72 (plan chunk 07 section 9.2 step 3): D-116's relaxation exists only on a development line. Since the seal this
# folder's line is sealed and refuses the value everywhere (tests/test_sealed_line_development_hosting.py,
# tests/test_ar1_sealed_line_refuses_development.py), so this module proves the development line's rules on that line.
def setUpModule():
    unittest.enterModuleContext(development_line())


def facts(**changes):
    value = installation()
    value['environment'] = 'production'
    for target in value['database_targets'].values():
        target['host'] = HOST
    value.update(changes)
    return value


def document(**changes):
    value = {'installation_id': installation()['installation_id'], 'origin': installation()['origin'],
             'database_host': HOST, 'until': 'sealed-release'}
    value.update(changes)
    return value


def value(**changes):
    return json.dumps(document(**changes))


def raw(**changes):
    """The value as typed, its characters unescaped."""
    return json.dumps(document(**changes), ensure_ascii=False)


class Layout:
    """A project folder: `appointment-system/release.json` and `appointment-settings/project.json`."""

    def __init__(self, test, release=DEVELOPMENT, project=None):
        temporary = tempfile.TemporaryDirectory(prefix='owed-panel-dev-')
        test.addCleanup(temporary.cleanup)
        self.project = Path(temporary.name).resolve() / 'client'
        self.root = self.project / 'appointment-system'
        self.root.mkdir(parents=True)
        self.settings = self.project / 'appointment-settings'
        self.settings.mkdir()
        self.file = self.settings / 'project.json'
        self.release(release)
        self.write(facts() if project is None else project)

    def release(self, name):
        (self.root / 'release.json').write_text(json.dumps({'release': name}))

    def write(self, data):
        self.file.write_text(json.dumps(data))


class Parsed(unittest.TestCase):
    def test_only_the_exact_four_field_object_is_accepted(self):
        self.assertEqual(dh.parsed(value()), document())
        refused = {
            'absent': None, 'empty': '', 'bytes': value().encode(), 'object': document(), 'number': 7,
            'not json': '{installation_id}', 'a list': json.dumps([document()]), 'a string': json.dumps('x'),
            'extra field': value(extra='x'), 'missing field': json.dumps({k: v for k, v in document().items() if k != 'origin'}),
            'empty field': value(origin=''), 'number field': value(database_host=5), 'null field': value(origin=None),
            'another until': value(until='sealed'), 'until absent': json.dumps({k: v for k, v in document().items() if k != 'until'}),
            'duplicate field': value()[:-1] + ', "origin": "https://other.example.test"}',
            'NaN': value()[:-1] + ', "x": NaN}', 'Infinity': '{"installation_id": Infinity}',
            'lone surrogate': raw(origin='https://practice.example.test\ud800'),
        }
        for name, item in refused.items():
            with self.subTest(name=name):
                self.assertIsNone(dh.parsed(item))

    def test_the_size_limit_counts_utf8_bytes(self):
        base = len(value(installation_id='').encode())
        exact = value(installation_id='a' * (dh.LIMIT - base))
        self.assertEqual(len(exact.encode('utf-8')), dh.LIMIT)
        self.assertIsNotNone(dh.parsed(exact))
        self.assertIsNone(dh.parsed(value(installation_id='a' * (dh.LIMIT - base + 1))))
        # Fewer characters than the limit, more bytes: refused by its bytes.
        wide = raw(installation_id='é' * ((dh.LIMIT - base) // 2 + 1))
        self.assertLess(len(wide), dh.LIMIT)
        self.assertIsNone(dh.parsed(wide))
        self.assertIsNone(dh.parsed('[' * 2000))


class ReleaseName(unittest.TestCase):
    def test_the_copy_s_own_manifest_names_its_release(self):
        layout = Layout(self)
        self.assertEqual(dh.release_name(layout.root), DEVELOPMENT)
        self.assertTrue(dh.development_release(layout.root))
        for name in (SEALED, '2.0.0', '2.0.0-dev.0', '2.0.0-dev', '2.0.0-DEV.1', 'x'):
            with self.subTest(name=name):
                layout.release(name)
                self.assertFalse(dh.development_release(layout.root))
        # The real release copy this suite runs from is itself a development build.
        self.assertTrue(dh.development_release(RELEASE))

    def test_an_unreadable_manifest_counts_as_sealed(self):
        layout = Layout(self)
        manifest = layout.root / 'release.json'
        for content in (b'{"release": 2}', b'[]', b'not json', b'{"release": "2.0.0-dev.1", "release": "2.0.0-dev.2"}',
                        b'{"release": NaN}', b'\xff\xfe', b' ' * (dh.MANIFEST_LIMIT + 1)):
            with self.subTest(content=content[:30]):
                manifest.write_bytes(content)
                self.assertIsNone(dh.release_name(layout.root))
                self.assertFalse(dh.development_release(layout.root))
        manifest.unlink()
        self.assertIsNone(dh.release_name(layout.root))
        manifest.mkdir()
        self.assertIsNone(dh.release_name(layout.root))
        manifest.rmdir()
        foreign = layout.project / 'foreign.json'
        foreign.write_text(json.dumps({'release': DEVELOPMENT}))
        manifest.symlink_to(foreign)
        self.assertIsNone(dh.release_name(layout.root))
        self.assertFalse(dh.development_release(layout.root))


class ProjectFacts(unittest.TestCase):
    def test_the_named_file_is_read_exactly_as_written(self):
        layout = Layout(self)
        self.assertEqual(dh.project_facts(layout.file), facts())

    def test_every_unreadable_file_is_refused(self):
        layout = Layout(self)
        for content in (b'[]', b'"text"', b'not json', b'{"a": 1, "a": 2}', b'{"a": NaN}', b'\xff',
                        b' ' * (dh.PROJECT_LIMIT + 1)):
            with self.subTest(content=content[:20]):
                layout.file.write_bytes(content)
                with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'named project settings are required'):
                    dh.project_facts(layout.file)
        layout.file.unlink()
        with self.assertRaises(dh.DevelopmentHostingRefused):
            dh.project_facts(layout.file)
        layout.file.mkdir()
        with self.assertRaises(dh.DevelopmentHostingRefused):
            dh.project_facts(layout.file)

    def test_a_link_to_the_file_or_any_folder_above_it_is_refused(self):
        layout = Layout(self)
        real = layout.project / 'real.json'
        real.write_text(json.dumps(facts()))
        linked = layout.settings / 'linked.json'
        linked.symlink_to(real)
        with self.assertRaises(dh.DevelopmentHostingRefused):
            dh.project_facts(linked)
        folder = layout.project / 'folder-link'
        folder.symlink_to(layout.settings, target_is_directory=True)
        with self.assertRaises(dh.DevelopmentHostingRefused):
            dh.project_facts(folder / 'project.json')


class Matches(unittest.TestCase):
    def test_the_value_names_this_installation_its_origin_and_its_one_host(self):
        self.assertTrue(dh.matches(document(), facts()))
        two_hosts = facts()
        two_hosts['database_targets']['journal']['host'] = 'other.example.test'
        cases = {'another installation': (document(installation_id='00000000-0000-4000-8000-000000000001'), facts()),
                 'another origin': (document(origin='https://other.example.test'), facts()),
                 'another host': (document(database_host='other.example.test'), facts()),
                 'a two-host manifest': (document(), two_hosts),
                 'no targets': (document(), {k: v for k, v in facts().items() if k != 'database_targets'}),
                 'empty targets': (document(), facts(database_targets={})),
                 'targets a list': (document(), facts(database_targets=[{'host': HOST}])),
                 'a target not an object': (document(), facts(database_targets={'web': HOST})),
                 'facts not an object': (document(), [facts()]),
                 'value not an object': (value(), facts())}
        for name, (item, data) in cases.items():
            with self.subTest(name=name):
                self.assertFalse(dh.matches(item, data))


class HostedAllowed(unittest.TestCase):
    def test_rule_one_needs_every_condition(self):
        layout = Layout(self)
        self.assertTrue(dh.hosted_allowed(layout.root, facts(), {dh.NAME: value(), **PRODUCTION}))
        cases = {'value absent': ({**PRODUCTION}, facts()),
                 'value malformed': ({dh.NAME: value()[:-1], **PRODUCTION}, facts()),
                 'another installation': ({dh.NAME: value(installation_id='00000000-0000-4000-8000-000000000002'), **PRODUCTION}, facts()),
                 'VERCEL missing': ({dh.NAME: value(), 'VERCEL_ENV': 'production'}, facts()),
                 'VERCEL 0': ({dh.NAME: value(), 'VERCEL': '0', 'VERCEL_ENV': 'production'}, facts()),
                 'VERCEL_ENV missing': ({dh.NAME: value(), 'VERCEL': '1'}, facts()),
                 'preview': ({dh.NAME: value(), 'VERCEL': '1', 'VERCEL_ENV': 'preview'}, facts()),
                 'development': ({dh.NAME: value(), 'VERCEL': '1', 'VERCEL_ENV': 'development'}, facts()),
                 'a test installation': ({dh.NAME: value(), **PRODUCTION}, facts(environment='test'))}
        for name, (environment, data) in cases.items():
            with self.subTest(name=name):
                self.assertFalse(dh.hosted_allowed(layout.root, data, environment))
        layout.release(SEALED)
        self.assertFalse(dh.hosted_allowed(layout.root, facts(), {dh.NAME: value(), **PRODUCTION}))


class ConnectionHost(unittest.TestCase):
    def test_the_host_comes_from_psycopg_s_own_parser(self):
        self.assertEqual(dh.connection_host('postgresql://owner:synthetic-password@' + HOST + ':5432/postgres'), HOST)
        self.assertEqual(dh.connection_host('host=' + HOST + ' dbname=postgres user=owner'), HOST)
        self.assertEqual(dh.connection_host('postgresql://a.example.test,b.example.test/postgres'), 'a.example.test,b.example.test')
        for item in (None, '', 5, b'host=x', 'dbname=postgres', "host='unterminated"):
            with self.subTest(item=item):
                self.assertIsNone(dh.connection_host(item))


class OperatorAllowed(unittest.TestCase):
    def test_rule_two_checks_the_value_the_copy_and_every_connection(self):
        layout = Layout(self)
        url = 'postgresql://owner@' + HOST + '/postgres'
        self.assertTrue(dh.operator_allowed(layout.root, facts(), value(), [url]))
        self.assertTrue(dh.operator_allowed(layout.root, facts(), value(), ()))
        self.assertTrue(dh.operator_allowed(layout.root, facts(), value(), (u for u in [url, url])))
        self.assertFalse(dh.operator_allowed(layout.root, facts(), value(), [url, 'postgresql://owner@other.example.test/x']))
        self.assertFalse(dh.operator_allowed(layout.root, facts(), value(), ['']))
        self.assertFalse(dh.operator_allowed(layout.root, facts(), value()[:-1], [url]))
        self.assertFalse(dh.operator_allowed(layout.root, facts(), value(origin='https://other.example.test'), [url]))
        layout.release(SEALED)
        self.assertFalse(dh.operator_allowed(layout.root, facts(), value(), [url]))


class OperatorDevelopment(unittest.TestCase):
    def setUp(self):
        self.layout = Layout(self)
        self.url = 'postgresql://owner@' + HOST + '/postgres'

    def call(self, item, urls=None, **keywords):
        return dh.operator_development(self.layout.root, self.layout.file, item,
                                       [self.url] if urls is None else urls, **keywords)

    def test_absent_is_the_strict_check_and_reads_nothing(self):
        self.layout.file.unlink()
        self.layout.release(SEALED)
        self.assertIs(self.call(None), False)

    def test_the_matching_value_is_accepted(self):
        self.assertIs(self.call(value()), True)
        self.assertIs(self.call(value(), urls=()), True)
        self.assertIs(self.call(value(), installation_id=installation()['installation_id']), True)

    def test_a_sealed_release_refuses_the_value_before_anything_else(self):
        self.layout.release(SEALED)
        self.layout.file.unlink()
        for item in (value(), '', 'anything'):
            with self.subTest(item=item), self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed release'):
                self.call(item)

    def test_every_mismatch_is_refused(self):
        cases = {'empty value': ('', None, {}), 'malformed': (value()[:-1], None, {}),
                 'another installation': (value(installation_id='00000000-0000-4000-8000-000000000003'), None, {}),
                 'another origin': (value(origin='https://other.example.test'), None, {}),
                 'another host in the value': (value(database_host='other.example.test'), None, {}),
                 'a connection to another host': (value(), ['postgresql://owner@other.example.test/postgres'], {}),
                 'one of two connections elsewhere': (value(), [self.url, 'host=other.example.test'], {}),
                 'another installation id for the installer': (value(), (), {'installation_id': '00000000-0000-4000-8000-000000000004'})}
        for name, (item, urls, keywords) in cases.items():
            with self.subTest(name=name), self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'does not match'):
                self.call(item, urls, **keywords)

    def test_a_missing_or_unreadable_project_file_is_refused(self):
        self.layout.file.write_text('[]')
        with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'named project settings'):
            self.call(value())
        self.layout.file.unlink()
        with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'named project settings'):
            self.call(value())

    def test_refuse_sealed_only_when_the_value_is_present(self):
        self.layout.release(SEALED)
        self.assertIsNone(dh.refuse_sealed(self.layout.root, False))
        with self.assertRaises(dh.DevelopmentHostingRefused):
            dh.refuse_sealed(self.layout.root, True)
        self.layout.release(DEVELOPMENT)
        self.assertIsNone(dh.refuse_sealed(self.layout.root, True))

    def test_refusals_carry_no_value_host_or_identity(self):
        secret = value(origin='https://secret-origin.example.test', database_host='secret-host.example.test')
        for release in (DEVELOPMENT, SEALED):
            self.layout.release(release)
            with self.assertRaises(dh.DevelopmentHostingRefused) as caught:
                self.call(secret, ['postgresql://owner:secret-password@secret-host.example.test/x'])
            text = str(caught.exception) + repr(caught.exception)
            for leaked in ('secret', HOST, installation()['installation_id'], 'password'):
                self.assertNotIn(leaked, text)


class RuntimeBinding(unittest.TestCase):
    """`runtime.py` (F2) with the release root moved to a project folder; `verify` is a recorded double."""

    def setUp(self):
        self.layout = Layout(self)
        self.verify = mock.Mock(return_value={'content_digest': 'd' * 64})
        for target, replacement in (('appointment_system.runtime._package_root', lambda: self.layout.root),
                                    ('tools.install.package.verify', self.verify)):
            patcher = mock.patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        runtime._hosted.cache_clear()
        runtime.contained_release.cache_clear()
        self.addCleanup(runtime._hosted.cache_clear)
        self.addCleanup(runtime.contained_release.cache_clear)

    def test_without_the_value_the_binding_is_the_strict_check(self):
        self.assertEqual(runtime.hosted_binding(self.layout.file, {}), (self.layout.root, 'd' * 64, False))
        self.verify.assert_called_once_with(self.layout.root, development=False)
        self.assertEqual(runtime.hosted_release(self.layout.file, {}), (self.layout.root, 'd' * 64))

    def test_the_matching_value_on_vercel_production_accepts_the_development_build(self):
        environment = {dh.NAME: value(), **PRODUCTION}
        self.assertEqual(runtime.hosted_binding(self.layout.file, environment), (self.layout.root, 'd' * 64, True))
        self.verify.assert_called_once_with(self.layout.root, development=True)

    def test_the_binding_is_made_once_per_process_and_keyed_by_its_inputs(self):
        environment = {dh.NAME: value(), **PRODUCTION, 'UNRELATED': 'x'}
        first = runtime.hosted_binding(self.layout.file, environment)
        # The file is not read again: a later change is not seen by this process.
        self.layout.write(facts(origin='https://other.example.test'))
        self.assertEqual(runtime.hosted_binding(self.layout.file, dict(environment, UNRELATED='y')), first)
        self.assertEqual(self.verify.call_count, 1)
        with self.assertRaises(dh.DevelopmentHostingRefused):
            runtime.hosted_binding(self.layout.file, dict(environment, VERCEL_ENV='preview'))

    def test_refusals_are_never_cached_and_never_verify(self):
        cases = {'sealed release': (SEALED, {dh.NAME: value(), **PRODUCTION}, 'sealed release'),
                 'another installation': (DEVELOPMENT, {dh.NAME: value(installation_id='00000000-0000-4000-8000-000000000005'), **PRODUCTION}, 'does not match'),
                 'preview': (DEVELOPMENT, {dh.NAME: value(), 'VERCEL': '1', 'VERCEL_ENV': 'preview'}, 'does not match'),
                 'not Vercel': (DEVELOPMENT, {dh.NAME: value(), 'VERCEL_ENV': 'production'}, 'does not match'),
                 'malformed': (DEVELOPMENT, {dh.NAME: '{', **PRODUCTION}, 'does not match'),
                 'empty': (DEVELOPMENT, {dh.NAME: '', **PRODUCTION}, 'does not match')}
        for name, (release, environment, words) in cases.items():
            with self.subTest(name=name):
                self.layout.release(release)
                for _ in range(2):
                    with self.assertRaisesRegex(dh.DevelopmentHostingRefused, words):
                        runtime.hosted_binding(self.layout.file, environment)
        self.verify.assert_not_called()
        self.assertEqual(runtime._hosted.cache_info().currsize, 0)
        # A test installation is refused too, by its own file.
        self.layout.release(DEVELOPMENT)
        self.layout.write(facts(environment='test'))
        with self.assertRaises(dh.DevelopmentHostingRefused):
            runtime.hosted_binding(self.layout.file, {dh.NAME: value(), **PRODUCTION})
        self.verify.assert_not_called()

    def test_only_its_own_project_file_is_bound(self):
        other = self.layout.project / 'other.json'
        other.write_text(json.dumps(facts()))
        with self.assertRaisesRegex(ValueError, 'its own project settings'):
            runtime.hosted_binding(other, {dh.NAME: value(), **PRODUCTION})
        self.verify.assert_not_called()

    def test_recheck_hosted_compares_the_strictly_parsed_installation(self):
        environment = {dh.NAME: value(), **PRODUCTION}
        self.assertIsNone(runtime.recheck_hosted(self.layout.root, facts(), environment))
        with self.assertRaises(dh.DevelopmentHostingRefused):
            runtime.recheck_hosted(self.layout.root, facts(origin='https://other.example.test'), environment)

    def test_operator_release_is_the_strict_check_without_the_value(self):
        self.assertEqual(runtime.operator_release(None, ['ignored']), (self.layout.root, 'd' * 64))
        self.verify.assert_called_once_with(self.layout.root)

    def test_operator_release_accepts_only_the_named_installation_and_host(self):
        url = 'postgresql://owner@' + HOST + '/postgres'
        self.assertEqual(runtime.operator_release(value(), [url]), (self.layout.root, 'd' * 64))
        self.verify.assert_called_once_with(self.layout.root, development=True)
        self.verify.reset_mock()
        for item, urls in ((value(), ['postgresql://owner@other.example.test/postgres']),
                           (value(origin='https://other.example.test'), [url]), ('', [url])):
            with self.subTest(item=item, urls=urls), self.assertRaises(dh.DevelopmentHostingRefused):
                runtime.operator_release(item, urls)
        self.layout.release(SEALED)
        with self.assertRaisesRegex(dh.DevelopmentHostingRefused, 'sealed'):
            runtime.operator_release(value(), [url])
        self.verify.assert_not_called()

    def test_recheck_operator(self):
        url = 'host=' + HOST
        self.assertIsNone(runtime.recheck_operator(None, {'anything': True}, ['host=other.example.test']))
        self.assertIsNone(runtime.recheck_operator(value(), facts(), [url]))
        for data, urls in ((facts(origin='https://other.example.test'), [url]), (facts(), ['host=other.example.test'])):
            with self.subTest(urls=urls), self.assertRaises(dh.DevelopmentHostingRefused):
                runtime.recheck_operator(value(), data, urls)


class CreateApplication(unittest.TestCase):
    """`create_application` binds, re-checks, configures the clearing call and wraps only when it is on."""

    PURGE = {'BOOKING_SITE_PURGE_URL': installation()['origin'] + '/api/clear-pages',
             'BOOKING_SITE_PURGE_KEY': 'K' * 43}

    def setUp(self):
        RuntimeBinding.setUp(self)
        self.document = facts()
        self.load = mock.Mock(side_effect=lambda path: mock.Mock(installation=mock.Mock(document=self.document)))
        self.application = mock.Mock(name='hosted application')
        self.hosted = mock.Mock(return_value=self.application)
        for target, replacement in (('appointment_system.configuration.load', self.load),
                                    ('appointment_system.hosting.create_hosted_application', self.hosted)):
            patcher = mock.patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(site_purge.configure, {})

    def test_without_the_clearing_values_the_application_is_returned_unwrapped(self):
        self.assertIs(runtime.create_application(self.layout.file, {}), self.application)
        self.load.assert_called_once_with(self.layout.file)
        self.assertEqual(self.hosted.call_args.kwargs, {'release_digest': 'd' * 64, 'development_hosting': False})
        self.assertEqual(site_purge.evidence(), {'declared': False, 'usable': False})

    def test_a_declared_but_unusable_clearing_call_is_not_wrapped(self):
        environment = {'BOOKING_SITE_PURGE_URL': 'https://other.example.test/api/clear-pages', 'BOOKING_SITE_PURGE_KEY': 'K' * 43}
        self.assertIs(runtime.create_application(self.layout.file, environment), self.application)
        self.assertEqual(site_purge.evidence(), {'declared': True, 'usable': False})

    def test_with_both_values_the_application_is_wrapped_after_the_answer(self):
        wrapped = runtime.create_application(self.layout.file, dict(self.PURGE))
        self.assertIsInstance(wrapped, site_purge.AfterResponse)
        self.assertIs(wrapped.app, self.application)
        self.assertIs(wrapped.caller, site_purge.current())
        self.assertEqual(site_purge.evidence(), {'declared': True, 'usable': True})

    def test_rule_one_rechecks_the_parsed_installation_before_anything_starts(self):
        environment = {dh.NAME: value(), **PRODUCTION}
        self.assertIs(runtime.create_application(self.layout.file, environment), self.application)
        self.assertIs(self.hosted.call_args.kwargs['development_hosting'], True)
        self.document = facts(origin='https://other.example.test')
        runtime._hosted.cache_clear()
        self.hosted.reset_mock()
        with self.assertRaises(dh.DevelopmentHostingRefused):
            runtime.create_application(self.layout.file, environment)
        self.hosted.assert_not_called()


def functions(path):
    tree = ast.parse(path.read_text())
    return {node.name: node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)}


def calls(node, name):
    return [item for item in ast.walk(node) if isinstance(item, ast.Call)
            and getattr(item.func, 'id', getattr(item.func, 'attr', None)) == name]


class SealTripwire(unittest.TestCase):
    """K6, review (b): inside `runtime.py` only rule 1 and rule 2 may ask `verify` for a development build."""

    def test_only_the_two_rules_ask_for_a_development_build(self):
        found = functions(RELEASE / 'engine/appointment_system/runtime.py')
        accepting = {}
        for name, node in found.items():
            for call in calls(node, 'verify'):
                keywords = {keyword.arg: keyword.value for keyword in call.keywords}
                if 'development' in keywords:
                    accepting.setdefault(name, []).append(ast.unparse(keywords['development']))
                else:
                    self.assertEqual(len(call.args), 1, name)
        self.assertEqual(accepting, {'_hosted': ['development'], 'operator_release': ['True']})
        # The strict check stays strict.
        self.assertEqual([ast.unparse(call) for call in calls(found['contained_release'], 'verify')], ['verify(root)'])
        # Rule 1: the sealed refusal and `hosted_allowed` come before the copy is verified, and `development` is the
        # value's presence only.
        hosted = found['_hosted']
        order = [call.func.id for call in calls(hosted, 'refuse_sealed') + calls(hosted, 'hosted_allowed') + calls(hosted, 'verify')]
        self.assertEqual(order, ['refuse_sealed', 'hosted_allowed', 'verify'])
        lines = {name: min(call.lineno for call in calls(hosted, name)) for name in ('refuse_sealed', 'hosted_allowed', 'verify')}
        self.assertLess(lines['refuse_sealed'], lines['hosted_allowed'])
        self.assertLess(lines['hosted_allowed'], lines['verify'])
        assigned = [ast.unparse(node.value) for node in ast.walk(hosted)
                    if isinstance(node, ast.Assign) and any(getattr(t, 'id', None) == 'development' for t in node.targets)]
        self.assertEqual(assigned, ['value is not None'])
        # Rule 2: the operator check comes before the development verify, and only with the value present.
        operator = found['operator_release']
        self.assertLess(calls(operator, 'operator_development')[0].lineno, calls(operator, 'verify')[0].lineno)
        self.assertLess(calls(operator, 'contained_release')[0].lineno, calls(operator, 'operator_development')[0].lineno)

    def test_only_the_named_callers_reach_the_two_rules(self):
        users = {}
        for folder in ('engine', 'tools'):
            for path in sorted((RELEASE / folder).rglob('*.py')):
                tree = ast.parse(path.read_text())
                names = {getattr(node.func, 'id', getattr(node.func, 'attr', None))
                         for node in ast.walk(tree) if isinstance(node, ast.Call)}
                for rule in ('hosted_binding', 'hosted_release', 'operator_release', 'operator_development',
                             'hosted_allowed', 'operator_allowed'):
                    if rule in names:
                        users.setdefault(rule, []).append(path.relative_to(RELEASE).as_posix())
        self.assertEqual(users, {
            'hosted_binding': ['engine/appointment_system/public_read.py', 'engine/appointment_system/runtime.py'],
            'operator_release': ['tools/initialize_profiles.py', 'tools/setup.py'],
            'operator_development': ['engine/appointment_system/runtime.py',
                                     'tools/install/host.py', 'tools/install/package.py'],
            'hosted_allowed': ['engine/appointment_system/runtime.py'],
            'operator_allowed': ['engine/appointment_system/development_hosting.py', 'engine/appointment_system/runtime.py'],
        })


if __name__ == '__main__':
    unittest.main()

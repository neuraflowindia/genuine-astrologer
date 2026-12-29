"""Chunk 04 D1: `tools/install/host.py` checks the website's `vercel.json`: nothing sends a package `/api` booking address
anywhere but `api/index.py`. The page addresses are the website's own; an old rule for `/admin` is one of them, and is
no longer the package's (2.0.0-rc.7). No account, no network."""
import json
from pathlib import Path
import shutil
import tempfile
import unittest

from unittest.mock import patch

from tools.install import host
from tools.install.host import prepare, routing_checks
from tools.install.package import PackageError
from . import test_contained_host as contained

RELEASE = Path(__file__).resolve().parents[1]


class RoutingChecks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def check(self, document):
        (self.root / 'vercel.json').write_text(json.dumps(document) if not isinstance(document, str) else document)
        return routing_checks(self.root)

    def test_no_file_means_no_forwarding_yet(self):
        self.assertEqual(routing_checks(self.root), {'google_repair_forwarding': False})

    def test_admin_is_not_an_address_of_the_package(self):
        self.assertFalse(hasattr(host, 'ADMIN_ROUTES'))
        for document in ({'redirects': [{'source': '/admin', 'destination': '/'}]},
                         {'rewrites': [{'source': '/admin/:path*', 'destination': '/404.html'}]}):
            with self.subTest(document=document):
                self.assertEqual(self.check(document), {'google_repair_forwarding': False})

    def test_the_page_addresses_belong_to_the_website(self):
        pages = [{'source': '/book', 'destination': '/book/index.html'}, {'source': '/my-booking/:path*', 'destination': '/my.html'},
                 {'source': '/booking', 'destination': '/somewhere-else'}]
        self.assertEqual(self.check({'rewrites': pages, 'redirects': [{'source': '/booking-help', 'destination': '/help'}]}),
                         {'google_repair_forwarding': False})

    def test_a_booking_address_sent_elsewhere_is_refused(self):
        cases = [
            ({'rewrites': [{'source': '/api/checkout/:path*', 'destination': '/api/other.py'}]}, 'booking addresses'),
            ({'redirects': [{'source': '/api/phone-code', 'destination': '/api/index.py'}]}, 'booking addresses'),
            ({'rewrites': [{'source': '/assets/appointment-system/:file', 'destination': '/x.js'}]}, 'booking addresses'),
        ]
        for document, message in cases:
            with self.subTest(document=document), self.assertRaisesRegex(PackageError, message):
                self.check(document)

    def test_an_unreadable_file_is_refused(self):
        for document in ('not json', '[]', {'rewrites': {}}, {'rewrites': ['/book']}, {'routes': 'x'}):
            with self.subTest(document=document), self.assertRaisesRegex(PackageError, 'not readable JSON'):
                self.check(document)
        self.assertEqual(self.check({'rewrites': [{'destination': '/x'}]}), {'google_repair_forwarding': False})
        broken = self.root / 'surfaces.json'
        broken.write_text('{}')
        with patch.object(host, 'CONTRACT', broken), self.assertRaisesRegex(PackageError, 'not readable JSON'):
            self.check({})
        (self.root / 'vercel.json').unlink()
        (self.root / 'vercel.json').symlink_to(broken)
        with self.assertRaisesRegex(PackageError, 'links are forbidden'):
            routing_checks(self.root)


class GoogleRepairRoute(unittest.TestCase):
    """2.0.0-rc.2 (RD-177): the calendar-approval page the websites keep as its own line is reported, and
    a rule that sends it anywhere but the application, or redirects it, is refused."""
    REPAIR = {'source': '/company/google-repair', 'destination': '/api/index.py'}
    setUp = RoutingChecks.setUp
    check = RoutingChecks.check

    def test_the_route_is_the_application_s_own_approval_page(self):
        from appointment_system.resource_consent import APPROVAL_PAGE
        self.assertEqual(host.GOOGLE_REPAIR, APPROVAL_PAGE)

    def test_the_kept_line_before_any_catch_all_is_reported(self):
        pages = [{'source': '/(.*)', 'destination': '/index.html'}]
        self.assertEqual(self.check({'rewrites': [self.REPAIR] + pages}),
                         {'google_repair_forwarding': True})
        self.assertEqual(self.check({'rewrites': [self.REPAIR]}), {'google_repair_forwarding': True})
        # A wider line that reaches it is forwarding too; a catch-all or a condition first is not.
        wider = {'source': '/company/:path*', 'destination': '/api/index.py'}
        self.assertEqual(self.check({'rewrites': [wider]}), {'google_repair_forwarding': True})
        self.assertEqual(self.check({'rewrites': pages + [self.REPAIR]}),
                         {'google_repair_forwarding': False})
        conditional = dict(self.REPAIR, has=[{'type': 'header', 'key': 'x-team'}])
        self.assertEqual(self.check({'rewrites': [conditional]}), {'google_repair_forwarding': False})
        self.assertEqual(self.check({'routes': [{'src': '^/company/google-repair$', 'dest': '/api/index.py'}]}),
                         {'google_repair_forwarding': True})
        other = {'source': '/company/other', 'destination': '/api/index.py'}
        self.assertEqual(self.check({'rewrites': [other]}), {'google_repair_forwarding': False})

    def test_the_approval_page_sent_elsewhere_or_redirected_is_refused(self):
        cases = [
            {'rewrites': [{'source': '/company/google-repair', 'destination': '/repair.html'}]},
            {'rewrites': [{'source': '/COMPANY/Google-Repair', 'destination': '/api/other.py'}]},
            {'redirects': [{'source': '/company/google-repair', 'destination': '/api/index.py'}]},
            {'redirects': [{'source': '/company/google-:rest', 'destination': 'https://elsewhere.example.com/'}]},
            {'routes': [{'src': '^/company/google-repair$', 'dest': '/index.html'}]},
            {'rewrites': [{'source': '/company/google-repair/:path*', 'destination': '/repair.html'}]},
        ]
        for document in cases:
            with self.subTest(document=document), self.assertRaisesRegex(PackageError, 'Send /company/google-repair'):
                self.check(document)


class PrepareReportsIt(unittest.TestCase):
    setUp = contained.ContainedHost.setUp

    def test_prepare_reports_the_forwarding_and_refuses_a_wrong_line_before_writing(self):
        (self.project / 'vercel.json').write_text(json.dumps({'rewrites': []}))
        answer = prepare(self.project, expected_root=self.project)
        self.assertFalse(answer['google_repair_forwarding'])
        self.assertNotIn('admin_forwarding', answer)
        shutil.rmtree(self.project / 'api')
        (self.project / 'vercel.json').write_text(json.dumps({'rewrites': [GoogleRepairRoute.REPAIR]}))
        self.assertTrue(prepare(self.project, expected_root=self.project)['google_repair_forwarding'])
        shutil.rmtree(self.project / 'api')
        (self.project / 'vercel.json').write_text(json.dumps({'redirects': [{'source': '/api/checkout', 'destination': '/x'}]}))
        with self.assertRaises(PackageError):
            prepare(self.project, expected_root=self.project)
        self.assertFalse((self.project / 'api').exists())


if __name__ == '__main__':
    unittest.main()

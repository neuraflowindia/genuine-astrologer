"""2.0.0-rc.7 (contract §22): the room's own address is the only way in. The website has no `/admin` (it led to the room
from 2.0.0-rc.1 to 2.0.0-rc.6): every spelling, booking on or off, with and without the plug, answers exactly as an
address the website never had, no answer carries the room's address, and no file of the product names one.
No network: the application is driven in process."""
from pathlib import Path
import unittest

from fastapi.testclient import TestClient

from appointment_system.application import create_application
from appointment_system.configuration import installation
from appointment_system.plug_routes import PlugWiring
from appointment_system.secret_configuration import booking_settings
from .test_application import PublicStore, Reader, environment
from . import plug_room

RELEASE = Path(__file__).resolve().parents[1]
ADDRESSES = ('/admin', '/admin/', '/admin/x/y', '/ADMIN/Bookings', '/admin//deep/../path', '/admin?next=https://elsewhere.example.test',
             '/admin.html', '/api/admin', '/api/admin/sign-in', '/dashboard', '/login', '/sign-in', '/staff')
UNKNOWN = '/never-an-address-here'


def wiring():
    return PlugWiring(plug_room.config(), None, None, None, None, None, None, None, '2.0.0-rc.7', {})


class NoSignInAddress(unittest.TestCase):
    def client(self, *, plug, enabled=True):
        app = create_application(PublicStore(), booking_settings(environment()), verified_client_address=lambda request: '127.0.0.1',
                                 projection_reader=Reader(enabled), plug=plug)
        client = TestClient(app, base_url=installation()['origin'])
        self.addCleanup(client.close)
        return client

    def test_every_spelling_answers_as_an_address_the_website_never_had(self):
        origin = {'Origin': installation()['origin']}
        for plug in (wiring(), None):
            for enabled in (True, False):
                client = self.client(plug=plug, enabled=enabled)
                for method in ('GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'):
                    unknown = client.request(method, UNKNOWN, headers=origin, follow_redirects=False)
                    self.assertGreaterEqual(unknown.status_code, 400)
                    for path in ADDRESSES:
                        with self.subTest(plug=plug is not None, enabled=enabled, method=method, path=path):
                            answer = client.request(method, path, headers=origin, follow_redirects=False)
                            self.assertEqual((answer.status_code, answer.content), (unknown.status_code, unknown.content))
                            self.assertNotIn('location', answer.headers)
                            self.assertNotIn(plug_room.ROOM_ORIGIN, str(answer.headers) + answer.text)

    def test_the_application_has_no_such_route(self):
        client = self.client(plug=wiring())
        paths = {getattr(route, 'path', '') for route in client.app.routes}
        self.assertFalse([path for path in paths if 'admin' in path.lower() or 'login' in path.lower()])

    def test_no_file_of_the_product_names_it(self):
        named = [str(path.relative_to(RELEASE)) for folder in ('engine', 'hosting', 'contracts', 'tools', 'browser', 'web')
                 if (RELEASE / folder).is_dir() for path in sorted((RELEASE / folder).rglob('*'))
                 if path.is_file() and path.suffix in {'.py', '.mjs', '.js', '.ts', '.tsx', '.json', '.html', '.css'}
                 and '__pycache__' not in path.parts and 'node_modules' not in path.parts
                 and '/admin' in path.read_text(encoding='utf-8').lower()]
        self.assertEqual(named, [])


if __name__ == '__main__':
    unittest.main()

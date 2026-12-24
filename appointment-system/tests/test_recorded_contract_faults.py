"""N-1 and N-6 (the last security look at 2.0.0-rc.2, put right in 2.0.0-rc.3): what the room contract says about the
installation id and about a refused Google approval is what the code does. No database, no provider."""
from pathlib import Path
import unittest

from . import test_plug_removed_addresses
from .fixtures import installation
from .test_resource_consent_connect import STATE

RELEASE = Path(__file__).resolve().parents[1]
CONTRACT = ' '.join((RELEASE / 'docs/room-plug.md').read_text().split())


class ContractSaysWhatTheCodeDoes(unittest.TestCase):
    client = test_plug_removed_addresses.RemovedAddresses.client

    def test_the_installation_id_is_public_and_the_contract_says_so(self):
        # The website's own browser code takes it from the page, so every visitor can read it.
        self.assertIn('createFormat3Booking({installation_id,', (RELEASE / 'browser/booking/format-3.mjs').read_text())
        self.assertIn("'/open/'+", (RELEASE / 'engine/appointment_system/application.py').read_text().replace(' ', ''))
        self.assertIn("*The installation id* is the website's public name, not a secret", CONTRACT)

    def test_a_refused_approval_answers_the_message_the_contract_names_and_the_page_shows_its_own(self):
        client = self.client()
        refused = client.get('/api/company/resources/callback', params={'state': STATE, 'code': 'synthetic'},
                             headers={'Origin': installation()['origin']})
        self.assertEqual(set(refused.json()), {'code', 'message'})
        self.assertIn('general message, "' + refused.json()['message'] + '"', CONTRACT)
        script = client.get('/api/company/google-repair.js').text
        self.assertIn('on failure, whatever the reason: "The approval was not saved. Please ask for a new link."', CONTRACT)
        self.assertIn("const FAILED='The approval was not saved. Please ask for a new link.';", script)
        self.assertNotIn('.message', script)


if __name__ == '__main__':
    unittest.main()

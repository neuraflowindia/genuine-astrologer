"""rc.3's checkout members through Python (no database): the way `chat`, `contact_channel`, and a missing email while the
website's `email_required` is on. The model judges each value; the way, the number and the channel together are the
database's (`contact_channel_answer`, 085; `test_sql_joined_functions`)."""
import unittest
from uuid import uuid4

from pydantic import ValidationError

from appointment_system.models import BookingRequest
from .test_booking_request_v3 import BASE, v3
from .test_checkout_people import Answers as CheckoutRoute


class Model(unittest.TestCase):
    def valid(self, **changes):
        return BookingRequest.model_validate(v3(request_id=str(uuid4()), **changes))

    def test_the_way_and_the_channel(self):
        for way in ('google_meet', 'phone', 'in_person', 'chat'):
            self.assertEqual(self.valid(meeting=way).meeting, way)
        for channel in ('whatsapp', 'phone', None):
            self.assertEqual(self.valid(meeting='phone', contact_channel=channel).contact_channel, channel)
        for changes in ({'meeting': 'whatsapp'}, {'contact_channel': 'phone_in'}, {'contact_channel': 'sms'},
                        {'contact_channel': True}, {'contact_channel': ['phone']}, {'contact_channel': ''}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                self.valid(**changes)

    def test_a_request_without_a_channel_dumps_as_before(self):
        # Its fingerprint is made from this dump, so a request that sends none keeps the one it had.
        self.assertNotIn('contact_channel', self.valid().model_dump(mode='json'))
        self.assertNotIn('contact_channel', self.valid(contact_channel=None).model_dump(mode='json'))
        self.assertEqual(self.valid(contact_channel='whatsapp').model_dump(mode='json')['contact_channel'], 'whatsapp')

    def test_no_channel_without_a_promise(self):
        old = dict(BASE, email='visitor@example.com', normalization_version=2, payment_method='online', request_id=str(uuid4()))
        BookingRequest.model_validate(old)
        with self.assertRaises(ValidationError):
            BookingRequest.model_validate(old | {'contact_channel': 'phone'})


class Route(unittest.TestCase):
    setUp = CheckoutRoute.setUp
    checkout = CheckoutRoute.checkout

    def test_a_way_a_number_and_a_channel_that_do_not_fit(self):
        self.store.answer = {'code': 'contact_unavailable', 'phone': '+919876543210'}
        response = self.checkout(v3(meeting='phone', contact_channel='phone'))
        self.assertEqual((response.status_code, response.json()),
                         (422, {'code': 'contact_unavailable', 'message': 'We cannot reach you this way on this number. Please check it, or choose another way.'}))
        draft = self.store.reserved[-1][1]
        self.assertEqual((draft.meeting, draft.contact_channel), ('phone', 'phone'))

    def test_a_missing_email_names_its_field(self):
        self.store.answer = {'code': 'invalid_details', 'fields': ['email']}
        response = self.checkout(v3())
        self.assertEqual((response.status_code, response.json()['code'], response.json()['fields']),
                         (422, 'invalid_details', ['email']))
        self.store.answer = {'code': 'invalid_details', 'fields': ['email', 'age_years']}
        self.assertNotIn('fields', self.checkout(v3()).json())


if __name__ == '__main__':
    unittest.main()

"""A chat's or an audio call's private copy on her own calendar (093); no provider is contacted, everything invented.

The identity, the binding, the delete and the bounded requests are the Meet adapter's own (`test_provider_meeting`); here
is what differs: what is written, that nobody is invited and no meeting made, and which bookings reach it.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
from types import SimpleNamespace
from unittest.mock import patch

import httpx

from appointment_system import google_delivery, message_pack
from appointment_system.configuration import Profile
from appointment_system import configuration
from appointment_system.google_oauth import Access, Grant, RESOURCE_SCOPES
from appointment_system.google_workspace import WorkspaceFailure, event_id
from appointment_system.provider_meeting import ProviderMeeting, event_words, meeting_resource
from appointment_system.provider_talk import ProviderTalk
from appointment_system.settings import BusinessSettings, Installation
from tools.format3 import pack_builder
from .fixtures import installation
from .settings_v3_cases import base, provider, service
from .test_default_words import registered, words
from .test_provider_meeting import HERS, MeetingFixture, conference
from .test_snapshot_readers_v3 import booking, booking_snapshot

WAYS = (('chat', 'whatsapp', 'WhatsApp chat', 'व्हाट्सऐप चैट'), ('phone', 'whatsapp', 'WhatsApp call', 'व्हाट्सऐप कॉल'),
        ('phone', 'phone', 'Phone call', 'फ़ोन कॉल'), ('phone', None, 'Phone call', 'फ़ोन कॉल'))


class TalkFixture(MeetingFixture):
    def setUp(self):
        super().setUp()
        self.booking = self.talk('chat', 'whatsapp')

    def talk(self, meeting, channel, language='en'):
        """What the job holds (093 calendar_copy_snapshot): the booking's snapshot, and how the customer is reached."""
        row = booking(meeting)
        row['service_snapshot'] = dict(row['service_snapshot'], message_language=language)
        return booking_snapshot(row) | {'booking_number': '48271953'} | ({} if channel is None else {'contact_channel': channel})

    def adapter(self, responses, cls=ProviderTalk):
        return super().adapter(responses, cls)

    def event(self, **changes):
        """What Google returns for the copy: the body itself, hers."""
        return (ProviderTalk(self.access, self.resource).body(self.booking)
                | {'organizer': {'email': HERS, 'self': True}, 'etag': '"synthetic-etag"', 'status': 'confirmed'} | changes)


class Written(TalkFixture):
    def test_a_plain_private_event_and_nothing_of_the_customer(self):
        for meeting, channel, place, _ in WAYS:
            with self.subTest(meeting=meeting, channel=channel):
                self.requests.clear()
                self.booking = self.talk(meeting, channel)
                self.booking['preparation']['notes'] = 'Synthetic private question about marriage'
                made = self.adapter([(404, None), (201, self.event())]).ensure_meeting(self.booking)
                identifier = event_id(self.booking['id'], 1)
                self.assertEqual(made, {'state': 'ready', 'event_id': identifier, 'meet_url': None})
                self.assertEqual([request.method for request in self.requests], ['GET', 'POST'])
                self.assertEqual({request.url.path.split('/events')[0] for request in self.requests}, {'/calendar/v3/calendars/' + HERS})
                self.assertEqual(list(self.requests[1].url.params.multi_items()), [('sendUpdates', 'none')])
                starts, ends = self.booking['starts_at'], self.booking['ends_at']
                self.assertEqual(json.loads(self.requests[1].content), {
                    'id': identifier, 'summary': 'Example Practice · कुंडली देखना',
                    'description': 'Booking reference: ' + self.booking['request_id']
                                   + '\nThe booking details stay in the website’s booking system.',
                    'location': place,
                    'start': {'dateTime': datetime.fromisoformat(starts).isoformat(), 'timeZone': 'Asia/Kolkata'},
                    'end': {'dateTime': datetime.fromisoformat(ends).isoformat(), 'timeZone': 'Asia/Kolkata'},
                    'visibility': 'private', 'reminders': {'useDefault': True},
                    'guestsCanInviteOthers': False, 'guestsCanModify': False, 'guestsCanSeeOtherGuests': False,
                    'extendedProperties': {'private': {
                        'installation': installation()['installation_id'], 'project': 'example-practice',
                        'booking': self.booking['id'], 'revision': '1', 'resource': 'sudha'}}})
                sent = self.requests[1].content.decode()
                for private in self.private() + ('Synthetic private question', self.booking['email'], '+91'):
                    self.assertNotIn(private, sent)

    def test_the_place_is_in_her_language(self):
        for meeting, channel, english, hindi in WAYS:
            for language, place in (('en', english), ('hi', hindi), ('hi-Latn', english), ('other', english), (None, english)):
                with self.subTest(meeting=meeting, channel=channel, language=language):
                    body = ProviderTalk(self.access, self.resource).body(self.talk(meeting, channel, language))
                    self.assertEqual(body['location'], place)

    def test_the_pack_s_own_words_for_that_kind_else_its_usual_ones(self):
        document = registered(pack_builder.build(words(), 'https://practice.example.test').pack)
        pack = message_pack.parse(document)
        usual = event_words(self.talk('google_meet', None), pack)
        self.assertIn('4827 1953', usual[1])
        self.assertEqual([event_words(self.talk(meeting, channel), pack) for meeting, channel, _, _ in WAYS], [usual] * 4)
        body = ProviderTalk(self.access, self.resource, pack=pack).body(self.booking)
        self.assertEqual((body['summary'], body['description']), usual)
        with patch.object(message_pack, 'calendar_key', wraps=message_pack.calendar_key) as asked:
            for meeting, channel, _, _ in WAYS:
                event_words(self.talk(meeting, channel), pack)
        self.assertEqual([call.args[2:] for call in asked.call_args_list], [(meeting, channel) for meeting, channel, _, _ in WAYS])

    def test_a_past_time_is_still_written(self):
        past = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(days=2)
        self.booking |= {'starts_at': past.isoformat(), 'ends_at': (past + timedelta(minutes=45)).isoformat()}
        self.assertEqual(self.adapter([(404, None), (201, self.event())]).ensure_meeting(self.booking)['state'], 'ready')


class Checked(TalkFixture):
    def test_made_once_whatever_happened_to_the_answer(self):
        self.adapter([(200, self.event())]).ensure_meeting(self.booking)
        self.assertEqual([request.method for request in self.requests], ['GET'])
        self.requests.clear()
        self.adapter([(404, None), (409, None), (200, self.event())]).ensure_meeting(self.booking)
        self.assertEqual([request.method for request in self.requests], ['GET', 'POST', 'GET'])
        with self.assertRaisesRegex(WorkspaceFailure, 'google_service_unavailable'):
            self.adapter([(404, None), httpx.ReadTimeout('synthetic')]).ensure_meeting(self.booking)

    def test_anything_but_the_private_copy_is_refused(self):
        good = self.event()
        later = {'dateTime': (datetime.fromisoformat(self.booking['ends_at']) + timedelta(hours=1)).isoformat()}
        for changes in ({'id': 'ab' + '0' * 64}, {'organizer': {'email': 'meera@example.test'}}, {'status': 'cancelled'},
                        {'start': later}, {'end': later}, {'visibility': 'default'}, {'visibility': None},
                        {'attendees': [{'email': 'visitor@example.test'}]}, {'attendeesOmitted': True}, {'conferenceData': conference()},
                        {'hangoutLink': 'https://meet.google.com/abc-defg-hij'}, {'extendedProperties': {'private': {}}}, {'end': None}):
            with self.subTest(changes=changes), self.assertRaisesRegex(WorkspaceFailure, 'google_event_mismatch'):
                self.adapter([(200, good | changes)]).ensure_meeting(self.booking)

    def test_taken_out_under_its_own_identity_even_after_she_edited_it(self):
        edited = self.event(summary='Her own words', visibility='default', attendees=[{'email': 'friend@example.test'}])
        self.adapter([(200, edited), (204, None)]).cancel_meeting(self.booking)
        self.assertEqual([request.method for request in self.requests], ['GET', 'DELETE'])
        self.assertEqual(self.requests[1].headers['if-match'], '"synthetic-etag"')
        self.assertEqual(list(self.requests[1].url.params.multi_items()), [('sendUpdates', 'none')])
        # The privacy removal takes the way out of a stored payload: the delete never needs it.
        self.requests.clear()
        self.adapter([(200, self.event()), (204, None)]).cancel_meeting({k: v for k, v in self.booking.items() if k != 'contact_channel'})
        self.assertEqual(self.requests[1].method, 'DELETE')
        with self.assertRaisesRegex(WorkspaceFailure, 'google_event_mismatch'):
            self.adapter([(200, self.event(organizer={'email': 'meera@example.test'}))]).cancel_meeting(self.booking)


class Reached(TalkFixture):
    def test_each_adapter_takes_only_its_own_kinds(self):
        self.assertEqual(meeting_resource(self.booking, ProviderTalk.MEETINGS), 'calendar_sudha')
        with self.assertRaisesRegex(WorkspaceFailure, 'google_calendar_binding_invalid'):
            meeting_resource(self.booking)
        for cls, wrong in ((ProviderTalk, booking_snapshot(booking())), (ProviderTalk, booking_snapshot(booking('in_person'))),
                           (ProviderTalk, booking_snapshot(booking('internal'))), (ProviderMeeting, self.booking)):
            with self.subTest(cls=cls.__name__, meeting=wrong['service_snapshot']['meeting']):
                with self.assertRaisesRegex(WorkspaceFailure, 'google_calendar_binding_invalid'):
                    cls(self.access, self.resource).body(wrong)
        old = deepcopy(self.booking)
        old['service_snapshot']['settings_version'] = 2
        with self.assertRaisesRegex(WorkspaceFailure, 'google_calendar_binding_invalid'):
            ProviderTalk(self.access, self.resource).body(old)

    def test_a_converted_website_s_one_person_has_it_on_the_website_s_own_calendar(self):
        document = base() | {'providers': [provider('default')], 'services': [service(owner='default')], 'offers': []}
        with patch.object(configuration, '_profile', Profile(Installation.parse(installation()), BusinessSettings.parse(document, allow_default=True))):
            owner = installation()['owners']['client_email']
            grant = Grant('client', 'synthetic-owner', owner, 'synthetic-refresh', RESOURCE_SCOPES['calendar'], None, ('calendar',))
            access = Access('synthetic-access', datetime.now(timezone.utc) + timedelta(hours=1), grant)
            talk = self.booking | {'resource_id': 'default',
                                   'service_snapshot': dict(self.booking['service_snapshot'], provider_id='default', resource_id='default')}
            body = ProviderTalk(access, 'calendar').body(talk)
        self.assertEqual((body['location'], body['extendedProperties']['private']['resource']), ('WhatsApp chat', 'default'))


class Dispatched(TalkFixture):
    """The worker's one calendar job at a time (`run_google_delivery_once`)."""

    def run_job(self, responses, **job):
        finished = []
        store = SimpleNamespace(claim_google_delivery=lambda: {'id': 'job', 'kind': 'booking_calendar', 'recipient_role': 'calendar', 'attempts': 1,
                                                               'payload': self.booking, 'obsolete': False} | job,
                                finish_google_delivery=lambda *values, **named: finished.append((values[1:], named)) or True)

        def google(request):
            self.requests.append(request)
            status, document = responses.pop(0)
            return httpx.Response(status, json=document) if document is not None else httpx.Response(status)
        with patch.object(google_delivery, 'refresh_resource_connection', return_value=self.access) as refreshed:
            result = google_delivery.run_google_delivery_once(store, SimpleNamespace(resources=object()), transport=httpx.MockTransport(google))
        if refreshed.called:
            self.assertEqual(refreshed.call_args.args[2], 'calendar_sudha')
        self.assertEqual(responses, [])
        return result, finished[0]

    def test_made_removed_and_given_up_on(self):
        result, (values, named) = self.run_job([(404, None), (201, self.event())])
        self.assertEqual((result, values[:4], named), ({'processed': 1, 'state': 'done'}, ('done', event_id(self.booking['id'], 1), None, None), {}))
        result, (values, _) = self.run_job([(200, self.event()), (204, None)], kind='booking_cancelled')
        self.assertEqual((result['state'], values[:4]), ('done', ('done', None, None, None)))
        result, (values, _) = self.run_job([(404, None)], obsolete=True)
        self.assertEqual((result['state'], values[:4]), ('obsolete', ('obsolete', None, None, None)))
        result, (values, _) = self.run_job([(404, None), (503, None)])
        self.assertEqual((result['state'], values[3]), ('failed', 'google_service_unavailable'))
        result, (values, _) = self.run_job([(200, self.event(status='cancelled'))])
        self.assertEqual((result['state'], values[3]), ('attention', 'google_event_mismatch'))

    def test_the_website_s_own_arrangement_reaches_no_calendar(self):
        self.booking['service_snapshot']['meeting'] = 'internal'
        result, (values, _) = self.run_job([])
        self.assertEqual((result['state'], values[3], self.requests), ('attention', 'google_calendar_binding_invalid', []))

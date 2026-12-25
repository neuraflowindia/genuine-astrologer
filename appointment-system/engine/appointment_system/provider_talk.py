"""A chat's or an audio call's private copy on her own calendar (2.0.0-rc.5, migration 093).

A video call stands in her calendar as its Meet (`provider_meeting.py`). A text chat or an audio call has no meeting to
make, so until 093 it was missing there. This writes it as a plain private event on the same calendar, under the same
permission, with the same identity, the message pack's own words for that kind and her own reminders; its place says how
the customer is reached ("WhatsApp chat", "WhatsApp call", "Phone call"). Never the customer's name, number or email:
nobody is invited, and Google sends nothing. The booking system stays the only record; this is a copy.
"""
from .google_workspace import WorkspaceFailure
from .message_pack import CALENDAR_WAYS, way_reached
from .provider_meeting import ProviderMeeting
from .receipt_view import timestamp


class ProviderTalk(ProviderMeeting):
    MEETINGS = ('phone', 'chat')
    POST = {'sendUpdates': 'none'}

    def body(self, booking):
        event, snapshot = self.shown(booking), booking['service_snapshot']
        words = CALENDAR_WAYS[way_reached(snapshot['meeting'], booking.get('contact_channel'))]
        return event | {'location': words.get(snapshot.get('message_language'), words['en'])}

    def validate_created(self, event, booking):
        """While making the copy: hers, not cancelled, the same times, private, and nobody invited and no meeting made."""
        identity = self.identity(booking)
        try:
            self._same_identity(event, identity)
            if (event.get('status') == 'cancelled' or timestamp(event['start']['dateTime']) != identity['start']
                    or timestamp(event['end']['dateTime']) != identity['end'] or event.get('visibility') != 'private'
                    or event.get('attendees', []) != [] or event.get('attendeesOmitted') is True
                    or event.get('conferenceData') or event.get('hangoutLink')):
                raise ValueError()
        except (KeyError, TypeError, ValueError, AttributeError):
            raise WorkspaceFailure('google_event_mismatch') from None

    def ensure_meeting(self, booking):
        """The copy under its own identity, made once however often this runs. A time already past is written too: the
        copy is then her record of it, as a visit's is."""
        body = self.body(booking)
        self.validate_created(self.found_or_made(body), booking)
        return {'state': 'ready', 'event_id': body['id'], 'meet_url': None}

"""P2 end to end on a real database: her Meet from payment to link (plan chunk 04 part A, review R-5), and since 093 the
private copy of a chat and an audio call; all invented.

One format 3 booking confirmed through the real payment path, its `booking_calendar` job claimed by
the real worker lane, the real Python dispatch (`run_google_delivery_once`) with the real refresh of a
synthetic sealed grant for `calendar_asha`, the real Meet adapter, and the real finish (046). Google is
an `httpx.MockTransport` that answers like her calendar: not there yet, made with the conference
pending, then made with one Meet link. The owner's calendar is connected too, so a fallback to it would
be possible and would show up as a request; it never does.
"""
from datetime import datetime,timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
import json
import httpx
from appointment_system import configuration
from appointment_system.configuration import Profile
from appointment_system.google_delivery import run_google_delivery_once
from appointment_system.google_oauth import Grant,RESOURCE_SCOPES,TOKEN,USERINFO
from appointment_system.google_resources import Resources
from appointment_system.settings import BusinessSettings,Installation
from tools.checks.sql_target import literal
from .settings_v3_cases import base,service
from .test_google_resources import WEB,cipher,spec
from .test_sql_meet_v3 import MEET,NOTIFY,MeetV3Fixture

HERS='asha@example.test'
OWNER='practice@example.test'
CALENDAR_SCOPES=sorted(RESOURCE_SCOPES['calendar'])
HER_EVENTS='/calendar/v3/calendars/'+HERS+'/events'
# Asha's messages are in Hindi, and so are her calendar's places (`calendar_file.CALENDAR_WAYS`).
CHAT,CALL='व्हाट्सऐप चैट','फ़ोन कॉल'


def conference(state):
    """Google's conference data: pending without entry points, or success with one video link."""
    if state=='pending':return {'createRequest':{'status':{'statusCode':'pending'}}}
    return {'createRequest':{'status':{'statusCode':'success'}},'conferenceSolution':{'key':{'type':'hangoutsMeet'}},
            'entryPoints':[{'entryPointType':'video','uri':MEET},{'entryPointType':'phone','uri':'tel:+1-555-0100'}]}


class DispatchFixture(MeetV3Fixture):
    """The process's own installation, her sealed grant and the owner's, and one Google that answers as her calendar."""

    def setUp(self):
        super().setUp()
        self.requests=[];self.created=None

    def bind(self,*,mapped):
        """The process's installation as the database holds it, with or without her map entry."""
        calendars={'asha':HERS} if mapped else None
        self.install(NOTIFY,calendars)
        facts=self.installed()
        self.assertEqual(facts.get('resource_calendars'),calendars)
        bound=patch.object(configuration,'_profile',Profile(Installation.parse(facts),BusinessSettings.parse(self.document)))
        bound.start();self.addCleanup(bound.stop)
        document=spec()
        if mapped:document['resources']['calendar_asha']=dict(owner_email=HERS,active_client=WEB,retained_clients=[WEB])
        self.registry=Resources(document,cipher(),transport=httpx.MockTransport(self.google))
        self.assertEqual(self.db.scalar('SELECT appointment_system.configure_google_resources('+literal(self.registry.metadata())+'::jsonb);'),'t')
        self.addCleanup(self.db.sql,'TRUNCATE appointment_system.google_workbooks,appointment_system.google_resources,appointment_system.google_resource_grants CASCADE;')
        # The owner's calendar is connected as well: any fallback to it would refresh and call it.
        self.seal('calendar',Grant('client','123456789',OWNER,'synthetic-owner-refresh',RESOURCE_SCOPES['calendar'],None,('calendar',)))
        if mapped:self.seal('calendar_asha',Grant('doctor-asha','synthetic-asha',HERS,'synthetic-asha-refresh',RESOURCE_SCOPES['calendar'],None,('calendar_asha',)))
        self.services=SimpleNamespace(resources=self.registry)

    def seal(self,resource,grant):
        identifier=str(uuid4())
        args=[resource,0,identifier,grant.subject,grant.email,WEB]
        self.assertEqual(self.db.scalar('SELECT appointment_system.install_resource_grant('+','.join(literal(a) for a in args)+',ARRAY['+literal(resource)+
                                        ']::text[],'+literal(CALENDAR_SCOPES)+'::jsonb,'+literal(cipher().seal(identifier,WEB,grant))+",NULL,'v1');"),'t')

    def google(self,request):
        """Her Google: tokens and identity for her grant only, then her calendar's events."""
        self.requests.append(request)
        url=str(request.url).split('?')[0]
        if url==TOKEN:
            refresh=dict(item.split('=',1) for item in request.content.decode().split('&'))['refresh_token']
            self.assertEqual(refresh,'synthetic-asha-refresh','Only her grant is ever refreshed.')
            return httpx.Response(200,json={'access_token':'synthetic-asha','expires_in':3600,'token_type':'Bearer','scope':' '.join(CALENDAR_SCOPES)})
        if url==USERINFO:
            return httpx.Response(200,json={'sub':'synthetic-asha','email':HERS,'email_verified':True})
        self.assertTrue(request.url.path.startswith(HER_EVENTS),request.url.path)
        return self.events(request)

    def events(self,request):
        """Her calendar: an event made with its conference pending, then ready."""
        if request.method=='POST':
            body=json.loads(request.content)
            self.created=body|{'organizer':{'email':HERS},'etag':'"synthetic-etag"','status':'confirmed'}
            return httpx.Response(200,json=self.created|{'conferenceData':conference('pending')})
        if self.created is None:return httpx.Response(404)
        return httpx.Response(200,json=self.created|{'conferenceData':conference('success')})

    def turn(self):
        return run_google_delivery_once(self.worker,self.services,transport=httpx.MockTransport(self.google),resource='calendar')

    def due(self,booking):
        self.db.sql('UPDATE appointment_system.delivery_jobs SET next_attempt_at=clock_timestamp() WHERE booking_id='+literal(booking['booking'])+
                    " AND kind='booking_calendar';")


class MeetDispatchSQL(DispatchFixture):
    def test_her_meet_goes_from_payment_to_a_ready_link_on_her_calendar(self):
        self.bind(mapped=True)
        booking=self.paid(email='visitor@example.test')
        job=self.calendar_job(booking,'booking_calendar',1)
        self.assertEqual(self.turn(),{'processed':1,'state':'waiting'})
        self.assertEqual(self.meetings(booking),[[1,'waiting',None]])
        self.assertEqual(self.job_row(job)['state'],'retry_wait')
        self.due(booking)
        self.assertEqual(self.turn(),{'processed':1,'state':'done'})
        self.assertEqual(self.meetings(booking),[[1,'ready',MEET]])
        row=self.job_row(job)
        expected=self.db.scalar('SELECT appointment_system.calendar_event_identity(id,1,calendar_protocol) FROM appointment_system.bookings WHERE id='+literal(booking['booking'])+';')
        self.assertEqual((row['state'],row['provider_id'],row['last_error_code']),('completed',expected,None))
        follow=self.db.value("SELECT jsonb_agg(jsonb_build_array(kind,recipient_role,event_key) ORDER BY kind,recipient_role) FROM appointment_system.delivery_jobs "
                             "WHERE booking_id="+literal(booking['booking'])+" AND (event_key='meeting-ready' OR kind='booking_details');")
        # 053 (C8): a format 3 confirmation carries the link itself, so no booking_details email is queued.
        self.assertEqual(follow,[['sheet_booking','agency_sheet','meeting-ready'],['sheet_booking','client_sheet','meeting-ready']])
        receipt=self.db.value('SELECT appointment_system.booking_receipt_facts(b,clock_timestamp()) FROM appointment_system.bookings b WHERE id='+literal(booking['booking'])+';')
        self.assertEqual((receipt['meeting_state'],receipt['meet_url']),('ready',MEET))
        # What reached Google: her tokens twice, then only her calendar, with the event the database expects.
        calls=[(request.method,str(request.url).split('?')[0] if request.url.host!='www.googleapis.com' or 'calendar' not in request.url.path
                else request.url.path.replace(HER_EVENTS,'events')) for request in self.requests]
        self.assertEqual(calls,[('POST',TOKEN),('GET',USERINFO),('GET','events/'+expected),('POST','events'),
                                ('POST',TOKEN),('GET',USERINFO),('GET','events/'+expected)])
        made=[request for request in self.requests if request.method=='POST' and request.url.path==HER_EVENTS][0]
        self.assertEqual(dict(made.url.params),{'conferenceDataVersion':'1','sendUpdates':'none'})
        body=json.loads(made.content)
        self.assertEqual((body['id'],body['conferenceData']['createRequest']['requestId'],body['attendees']),(expected,expected,[{'email':'visitor@example.test'}]))
        self.assertFalse([request for request in self.requests if OWNER in str(request.url)])
        grant=self.db.value("SELECT jsonb_build_array(g.owner_role,g.revision,g.last_error_code) FROM appointment_system.google_resources r "
                            "JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id WHERE r.resource='calendar_asha';")
        self.assertEqual(grant,['doctor-asha',3,None])
        owner=self.db.value("SELECT jsonb_build_array(g.revision,g.refresh_lease) FROM appointment_system.google_resources r "
                            "JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id WHERE r.resource='calendar';")
        self.assertEqual(owner,[1,None])

    def test_without_her_map_entry_the_job_needs_attention_and_nobody_is_called(self):
        self.bind(mapped=False)
        booking=self.paid()
        job=self.calendar_job(booking,'booking_calendar',1)
        self.assertEqual(self.turn(),{'processed':1,'state':'attention'})
        row=self.job_row(job)
        self.assertEqual((row['state'],row['last_error_code'],row['provider_id']),('needs_review','google_calendar_binding_invalid',None))
        self.assertEqual(self.meetings(booking),[])
        receipt=self.db.value('SELECT appointment_system.booking_receipt_facts(b,clock_timestamp()) FROM appointment_system.bookings b WHERE id='+literal(booking['booking'])+';')
        self.assertEqual((receipt['meeting_state'],receipt['meet_url']),('needs_attention',None))
        self.assertEqual(self.requests,[])
        owner=self.db.value("SELECT jsonb_build_array(g.revision,g.refresh_lease,g.last_error_code) FROM appointment_system.google_resources r "
                            "JOIN appointment_system.google_resource_grants g ON g.id=r.grant_id WHERE r.resource='calendar';")
        self.assertEqual(owner,[1,None,None])
        self.assertEqual(self.db.scalar("SELECT count(*) FROM appointment_system.google_resources WHERE resource ~ '^calendar_';"),'0')
        self.assertEqual(self.turn(),{'processed':0})


class TalkDispatchSQL(DispatchFixture):
    """093: a chat and an audio call stand on her calendar as private events, follow the booking and leave it."""

    def setUp(self):
        super().setUp()
        self.standing={}
        self.document=base()|{'contact_rule':{'phone':['phone_in','whatsapp']}}
        self.document['services']=[service(meetings=['chat','phone'])]
        self.use(self.document)

    def events(self,request):
        """Her calendar, keeping what it is given; no conference is ever asked for or answered."""
        self.assertNotIn('conferenceDataVersion',request.url.params)
        identifier=request.url.path.removeprefix(HER_EVENTS).strip('/')
        if request.method=='POST':
            body=json.loads(request.content);self.assertNotIn(body['id'],self.standing)
            self.standing[body['id']]=body|{'organizer':{'email':HERS,'self':True},'etag':'"synthetic-etag"','status':'confirmed'}
            return httpx.Response(200,json=self.standing[body['id']])
        if identifier not in self.standing:return httpx.Response(404)
        if request.method=='DELETE':
            del self.standing[identifier];return httpx.Response(204)
        return httpx.Response(200,json=self.standing[identifier])

    def everything(self):
        """The worker's turns until her calendar's lane is empty; each one done or no longer needed."""
        states=[]
        while (answer:=self.turn())['processed']:states.append(answer['state'])
        return states

    def shown(self):
        """What stands there: the place in her message language, start and end."""
        return sorted((event['location'],*(datetime.fromisoformat(event[key]['dateTime']) for key in ('start','end'))) for event in self.standing.values())

    def test_a_chat_and_a_call_appear_move_and_leave(self):
        self.bind(mapped=True)
        chat=self.talked('chat','10:00');call=self.talked('phone','11:15')
        self.assertEqual(self.everything(),['done','done'])
        self.assertEqual(self.shown(),[(CALL,*self.times('11:15')),(CHAT,*self.times('10:00'))])
        for event in self.standing.values():
            self.assertEqual((event['visibility'],event.get('attendees'),event.get('conferenceData')),('private',None,None))
            for private in ('Synthetic Visitor','9876543212','visitor@example.test','1990-04-12','Synthetic town'):
                self.assertNotIn(private,json.dumps(event))
        for booking in (chat,call):
            self.assertEqual(self.meetings(booking),[])
            self.assertEqual(self.job_row(self.calendar_job(booking,'booking_calendar',1))['state'],'completed')
        # Moved by a day: the old entry leaves, the new one stands; then cancelled: nothing is left of it.
        self.assertEqual(self.move(chat,'10:00',day=self.local_day(3))['code'],'rescheduled')
        self.assertEqual(self.everything(),['done','done'])
        self.assertEqual([place for place,_,_ in self.shown()],[CALL,CHAT])
        self.assertEqual(self.shown()[1],(CHAT,*self.times('10:00',self.local_day(3))))
        self.assertEqual(self.cancel(call)['code'],'cancelled')
        self.assertEqual(self.everything(),['done'])
        self.assertEqual([place for place,_,_ in self.shown()],[CHAT])
        self.assertEqual(self.cancel(chat,revision=2)['code'],'cancelled')
        self.assertEqual(self.everything(),['done'])
        self.assertEqual(self.standing,{})
        self.assertFalse([request for request in self.requests if OWNER in str(request.url)])

    def test_moved_between_the_claim_and_the_answer_nothing_stays_behind(self):
        """The worker made the entry while the booking was moved: its answer comes late, and the entry is taken out again."""
        self.bind(mapped=True)
        chat=self.talked('chat','10:00')
        ordinary=self.events
        def slow(request):
            answer=ordinary(request)
            if request.method=='POST' and self.revision(chat)==1:self.assertEqual(self.move(chat,'11:00')['code'],'rescheduled')
            return answer
        with patch.object(self,'events',slow):self.assertEqual(self.turn(),{'processed':1,'state':'done'})
        self.assertEqual(self.job_row(self.calendar_job(chat,'booking_calendar',1))['state'],'suppressed')
        self.assertEqual(len(self.standing),1)
        self.assertEqual(sorted(self.everything()),['done','done'])
        self.assertEqual(self.shown(),[(CHAT,*self.times('11:00'))])

    def times(self,local,day=None):
        start=datetime.fromisoformat(self.at(local,day))
        return start,start+timedelta(minutes=45)

    def talked(self,meeting,local):
        return self.paid(meeting=meeting,email='visitor@example.test',start=self.at(local),order='order_'+meeting,payment='pay_'+meeting)

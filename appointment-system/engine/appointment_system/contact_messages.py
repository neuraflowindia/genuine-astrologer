"""Versioned contact emails. Codes exist only in memory or protected ciphertext.

A format-3 course interest's emails (053: the visitor's thank-you `acknowledgement` and her
`teacher_notice`) are rendered from the message pack only (`render_format3_contact`), with the
reply-to frozen with the job: her published email on the visitor's, none on hers (the
visitor's email is in its body). Every other enquiry keeps its message exactly.

2.0.0-rc.7: on a website whose message pack has a `look`, the three emails of a contact message (the code, the thank-you
and the notice) wear it too (`own_look`), in short words of the engine's, and the notice holds the whole message with
everything the visitor gave. And the notice goes where the booking notices go (`notice_address`), as the database says.
"""
from datetime import date
import html
import hmac
import json
from uuid import UUID
from .configuration import installation,label,origin
from .mail_identity import tags_for
from .email_events import SENDER,PROJECT_TAG
from .resend_email import REPLY_TO,EmailFailure
from .receipt_view import timestamp


def course_interest(payload):
    """A format-3 course interest (045). Version 1/2 enquiries keep their messages byte for byte."""
    return isinstance(payload,dict) and type(payload.get('format')) is int and payload['format']==3


def format_3_interest(payload):
    """The claim's frozen interest facts (053): `format: 3` with the pack kind and state SQL derived."""
    return course_interest(payload) and 'pack_kind' in payload


FORMAT_3_CONTACT={'acknowledgement':'enqAck','teacher_notice':'enqTeacher'}


def render_format3_contact(job,pack):
    from . import message_pack
    from .configuration import installation
    try:
        job_id=str(UUID(str(job['id'])))
        data=job['payload']
        if pack is None:raise EmailFailure('message_pack_missing',definitely_rejected=True)
        kind=job['kind']
        if FORMAT_3_CONTACT.get(kind)!=data['pack_kind']:raise ValueError()
        interest=data['interest']
        expected=(interest['email'] if kind=='acknowledgement' else
                  installation().get('resource_notifications',{}).get(interest['teacher_id']))
        if not expected or job['destination']!=expected:raise ValueError()
        language=data['language']
        kind_spec=pack.kind(data['pack_kind'])
        state=message_pack.state_from_key(kind_spec,data['state'])
        templates=pack.message(kind_spec.id,'email',language,state)
        values=message_pack.interest_values(pack,data,language,'email')
        message_pack._need_values(templates,values,pack.links)
        made=message_pack.render_email(pack,templates,language,values,state,kind_id=kind_spec.id,facts=data)
        if made['reply_to']!=contact_reply(job):raise ValueError()
        payload={'from':SENDER,'to':[job['destination']],'subject':made['subject'],'text':made['text'],
                 'html':made['html'],'tags':tags_for(job_id,job.get('template_version',1))}
        if made['reply_to'] is not None:payload['reply_to']=made['reply_to']
        return payload
    except message_pack.NotSendable as refusal:
        raise EmailFailure(refusal.reason,definitely_rejected=True) from None
    except (KeyError,TypeError,ValueError,AttributeError,message_pack.PackInvalid):
        raise EmailFailure('email_message_invalid',definitely_rejected=True) from None


def contact_reply(job):
    """The reply-to frozen with a format-3 interest job: her published email on the visitor's thank-you, else none."""
    return job['payload'].get('reply_to') if job['kind']=='acknowledgement' else None


def visitor_reply(payload,reply):
    # An interest may come without an email (mobile first): replies then go to the practice inbox.
    return REPLY_TO if reply=='' and course_interest(payload) else reply


def notice_address():
    """Where the notice of a contact message goes: the one address of the booking notices, where the website has exactly
    one, else the business's own. SQL `enquiry_notice_address` (094) says the same."""
    declared=installation()
    notices=sorted(declared.get('resource_notifications',{}).values())
    if len({address.lower() for address in notices})==1:return notices[0]
    return declared['owners']['client_email']


# The words of the three emails in the website's own look, short, as the booking emails of a pack are. `{…}` is filled
# from the enquiry and never read as words of ours.
OWN_WORDS={
    'verification':{'subject':'Your code for {brand}','preview':'Your code is {code}','heading':'Your code',
        'facts':[{'k':'Code','v':'{code}','num':True}],'after':'It works for 5 minutes. Do not share it with anyone.',
        'foot':['If you did not ask for it, you can ignore this email.']},
    'acknowledgement':{'subject':'{brand} has your message','preview':'Thank you. We will get back to you.',
        'heading':'Thank you, {visitor}.','lead':'We have your message and will get back to you.',
        'foot':['To add something, reply to this email.']},
    'practice_notice':{'subject':'Message from {visitor}: {about}','preview':'{message}','heading':'Message from {visitor}.',
        'after':'To answer by email, reply to this email.','foot':['Sent by your website.']}}
MONTHS=('January','February','March','April','May','June','July','August','September','October','November','December')
NOTICE_FACTS=(('About','subject'),('Phone','phone'),('Email','email'),('Birth date','dob'),('Place','location'))


def said_date(value):
    """'1994-03-02' as a person writes it, '2 March 1994'; anything else as it is."""
    try:day=date.fromisoformat(value)
    except ValueError:return value
    return str(day.day)+' '+MONTHS[day.month-1]+' '+str(day.year)


def as_written(message):
    """The lines of a visitor's message, an empty one where they left space."""
    lines=[]
    for line in message.strip().split('\n'):
        if line.strip():lines.append(line)
        elif lines and lines[-1]:lines.append('')
    return lines


def own_look(kind,data,code,pack):
    """(subject, text, html) of one of the three emails, drawn as the website's booking emails are."""
    from .message_layout import email_html
    from .message_pack import fill,flat,plain_template
    language='en'
    brand=pack.brand.get(language) or label()
    parts=dict(OWN_WORDS[kind])
    values={'brand':brand,'code':code or '','visitor':data.get('name',''),'about':data.get('subject',''),
            'message':flat(data.get('message',''))[:140]}
    links={}
    if kind!='verification':
        written=as_written(data['message'])
        values|={'line'+str(n):line for n,line in enumerate(written) if line}
        parts['sections']=[{'h':'Message' if kind=='practice_notice' else 'Your message',
                            't':['{line'+str(n)+'}' if line else '' for n,line in enumerate(written)],'l':[]}]
    if kind=='practice_notice':
        given=[(name,key) for name,key in NOTICE_FACTS if data.get(key)]
        values|={key:said_date(data[key]) if key=='dob' else data[key] for _,key in given}
        parts['facts']=[{'k':name,'v':'{'+key+'}','num':False} for name,key in given]
        if data.get('phone'):
            links['whatsapp']={language:'https://wa.me/'+data['phone'].lstrip('+')}
            parts['button']={'t':'Reply on WhatsApp','u':'whatsapp'}
    # The page holds the message as one paragraph of lines, so even thousands of short lines stay within what is kept sealed.
    drawn=parts|({'sections':[dict(part,t=[part['t']]) for part in parts['sections']]} if 'sections' in parts else {})
    page=email_html(language=language,brand=brand,site=pack.site,parts=drawn,values=values,state={},links=links,
                    fill=fill,look=pack.look)
    subject=fill(parts['subject'],values,{})
    if len(subject)>200:subject=subject[:199].rstrip()+'…'
    return subject,fill(plain_template(parts,language,links),values,{}),page


def render_contact_message(job,keys,pack=None):
    """One email of an enquiry. `pack`: the website's message pack where it has a `look`; None keeps the plain emails."""
    try:
        job_id=str(UUID(str(job['id'])))
        reference=str(UUID(str(job['request_id'])))
        kind=job['kind'];code=None
        if kind=='verification':
            code=keys.open_code(job['code_ciphertext'],reference,job['payload']['email'],
                                job['generation'],timestamp(job['code_expires_at']),format=job['code_format'])
            subject='Verify your enquiry — '+label()
            lines=['Your enquiry verification code is: '+code,
                   'This code expires five minutes after it was requested. Enter it on the enquiry page.',
                   'If you did not request this code, you can ignore this email.']
        elif kind=='acknowledgement':
            subject='We received your enquiry — '+label()
            invitation='For information, visit '+origin()
            lines=['Your enquiry has been saved. This is not an appointment confirmation.',
                   'Enquiry reference: '+reference,invitation,'For help, reply to this email.']
            # No shared help desk for course interests (D-47): no reply invitation.
            if course_interest(job['payload']):lines=lines[:-1]
        elif kind=='practice_notice':
            subject='A new enquiry — '+label()
            lines=['A new course interest has been saved. This is not an appointment booking.' if course_interest(job['payload'])
                   else 'A verified enquiry has been saved. This is not an appointment booking.',
                   'Enquiry reference: '+reference,
                   'Its record is queued for your enquiry records.']
        else:raise ValueError()
        # The notice's address is the database's, frozen with the job: today's, or the business's own of a job made before 094.
        allowed=((notice_address(),installation()['owners']['client_email']) if kind=='practice_notice'
                 else (job['payload']['email'],))
        destination=job['destination']
        if destination not in allowed:raise ValueError()
        reply=job['payload']['email'] if kind=='practice_notice' and job.get('template_version',1)>=2 else REPLY_TO
        reply=visitor_reply(job['payload'],reply)
        if pack is not None and not course_interest(job['payload']):
            subject,text,page=own_look(kind,job['payload'],code,pack)
            return {'from':SENDER,'to':[destination],'reply_to':reply,'subject':subject,'text':text,'html':page,
                    'tags':tags_for(job_id,job.get('template_version',1))}
        return {'from':SENDER,'to':[destination],'reply_to':reply,'subject':subject,
                'text':'\n\n'.join(lines),'html':'<!doctype html><html lang="en"><body>'+''.join('<p>'+html.escape(v)+'</p>' for v in lines)+'</body></html>',
                'tags':tags_for(job_id,job.get('template_version',1))}
    except (KeyError,ValueError,TypeError,AttributeError):
        raise EmailFailure('email_message_invalid',definitely_rejected=True) from None


def seal_message(keys,job,payload):
    from .serialization import canonical
    identifier=str(UUID(str(job['id'])))
    body={'purpose':'appointment:v1:enquiry-message','job_id':identifier,'payload':payload,
          'digest_key_id':keys.digest_key.active}
    raw=canonical(body).decode()
    return keys.cipher.seal(keys.record('message',identifier),body),keys.digest('message',identifier,raw)


def open_message(keys,job):
    from cryptography.fernet import InvalidToken
    try:
        encrypted=job['message_ciphertext']
        identifier=str(UUID(str(job['id'])));format=job['message_format']
        if not isinstance(encrypted,str) or len(encrypted)>131072:raise ValueError()
        data,raw_bytes=keys.cipher.read(keys.record('message',identifier),encrypted,
            format=format,purpose='appointment:v1:enquiry-message')
        raw=raw_bytes.decode()
        expected={'purpose','job_id','payload'}|({'digest_key_id'} if format=='v1' else set())
        digest=(keys.digest('message',identifier,raw,key_id=data['digest_key_id']) if format=='v1'
                else keys.digest('message',raw,format=job['message_digest_format']))
        if (set(data)!=expected or data['job_id']!=identifier
            or not hmac.compare_digest(digest,job['message_digest'])):raise ValueError()
        payload=data['payload']
        if payload['to']!=[job['destination']]:raise ValueError()
        if format_3_interest(job['payload']):
            if payload.get('reply_to')!=contact_reply(job) or ('reply_to' in payload)!=(contact_reply(job) is not None):
                raise ValueError()
            return payload
        old_versioned=job.get('mail_format') in ('resend-legacy-job-v1','resend-legacy-untagged-job-v1')
        expected_reply=job['payload']['email'] if job['kind']=='practice_notice' and (job.get('template_version',1)>=2 or old_versioned) else REPLY_TO
        if expected_reply=='':expected_reply=visitor_reply(job['payload'],expected_reply)
        if payload['reply_to']!=expected_reply:raise ValueError()
        return payload
    except (InvalidToken,KeyError,ValueError,TypeError,UnicodeError):
        raise EmailFailure('email_snapshot_conflict',definitely_rejected=True) from None

"""What a settings save from the room refuses and what it takes off (2.0.0-rc.3, the fixes after the review), through the plug
with real keys, on the joined website of `joined_site`; everything invented.

1. A way without words. A save that newly offers a way (a chat; an audio call the contact rule now allows on WhatsApp) for
   which the website's current message pack has no line is refused, whoever saves: otherwise customers would pay for a way
   about which no confirmation can be sent. A website that lacked the line already may save everything else, and a website
   without any pack (nothing is sent there) everything.
2. `fees: null`. A client's key that leaves a service's own fees out keeps them, so `null` is how it takes the last one off.
"""
from copy import deepcopy
from uuid import uuid4

from tools.checks.sql_target import literal
from . import owed_message_pack
from .joined_site import LONG_CHAT, document
from .test_plug_end_to_end import Person, Session
from .test_sql_joined_races import SETTINGS, Moment
from .test_sql_ways_contact import RULE

OLDER_WAYS = ['google_meet', 'phone']
REFUSED = {'code': 'way_words_missing'}  # the room has a sentence of its own for it
LACKING = {'chat': 'meetingChat', 'whatsapp': 'meetingWhatsapp'}
MISSING = 'SELECT to_jsonb(appointment_system.message_pack_missing_words({pack}::jsonb,{document}::jsonb));'


def older(**changes):
    """The website as an earlier release left it: no chat, no rule for calls, no fee of its own for one."""
    value = document(**changes)
    del value['contact_rule']
    for service in value['services']:
        service['meetings'] = list(OLDER_WAYS)
        service.pop('fees', None)
    return value


def chat(settings):
    settings['services'][0]['meetings'] = [*settings['services'][0]['meetings'], 'chat']


def whatsapp(settings):
    settings['contact_rule'] = deepcopy(RULE)


def notice(settings):
    settings['notice_minutes'] = 45


class SavesFixture(Moment):
    def setUp(self):
        super().setUp()
        self.owner = Session(Person('client_owner'))

    def without(self, *names):
        """The website's own words, made before these lines existed."""
        pack = deepcopy(self.pack)
        for language in pack['languages']:
            for name in names:
                del pack['formats'][language]['forms'][LACKING[name]]
        return owed_message_pack.redigest(pack)

    def loading(self, pack):
        return ('SELECT appointment_system.configure_message_pack(' + literal(pack) + "::jsonb,'Synthetic pack');")

    def with_pack(self, saved, pack, *, then=None):
        """The website on `saved` with `pack` as its only one; `then` the document it has by now."""
        self.db.sql('DELETE FROM appointment_system.message_packs;')
        self.use(saved)
        self.db.value(self.loading(pack))
        if then is not None:
            self.use(then)

    def save(self, change, *, action='website.save', session=None):
        session = session or self.master
        # Each screen of the room reads what it draws: a client's key gets the fees with `fees.read` alone.
        read = self.room('fees.read' if action == 'fees.save' else 'website.read', session=session)
        settings = deepcopy(read['settings'])
        change(settings)
        return self.change(action, {'revision': read['revision'], 'settings': settings}, session=session)

    def current(self):
        return self.db.value('SELECT appointment_system.current_business();')

    def refused(self, answer):
        self.assertEqual((answer.status_code, answer.json()), (422, REFUSED), answer.text)

    def accepted(self, answer):
        self.assertEqual(answer.status_code, 200, answer.text)


class AWayWithoutWords(SavesFixture):
    def test_every_missing_line_is_listed_in_the_pack_s_order_and_the_first_is_the_older_answer(self):
        both = older()
        chat(both)
        whatsapp(both)
        languages = self.pack['languages']
        every = ['formats.' + language + '.forms.' + line for line in LACKING.values() for language in languages]
        for lacking, expected in ((LACKING, every), (('whatsapp',), every[len(languages):]), ((), [])):
            pack = self.without(*lacking)
            with self.subTest(lacking=list(lacking)):
                self.assertEqual(self.db.value(MISSING.format(pack=literal(pack), document=literal(both))), expected)
                self.assertEqual(self.db.value('SELECT to_jsonb(appointment_system.message_pack_meeting_words(' + literal(pack) + '::jsonb,' +
                                               literal(both) + '::jsonb));'), (expected or [None])[0])
        # Nothing is offered that needs a line it lacks.
        self.assertEqual(self.db.value(MISSING.format(pack=literal(self.without(*LACKING)), document=literal(older()))), [])

    def test_neither_the_team_nor_a_client_s_key_can_offer_it_before_the_words_are_loaded(self):
        self.with_pack(older(), self.without(*LACKING))
        before = self.current()
        self.refused(self.save(chat, action='fees.save'))
        self.refused(self.save(whatsapp))
        # The rule for calls is the client's own switch: the same answer for its key.
        self.refused(self.save(whatsapp, session=self.owner))
        self.assertEqual(self.current(), before)
        # Every other setting, and a rule that brings no new way, is saved as before.
        self.accepted(self.save(notice, session=self.owner))
        self.accepted(self.save(lambda settings: settings.update(contact_rule={'phone': ['phone_in']}), session=self.owner))
        # With the words of this release both are saved, by the same people.
        self.db.value(self.loading(self.pack))
        self.accepted(self.save(whatsapp, session=self.owner))
        self.accepted(self.save(chat, action='fees.save'))
        self.assertEqual((self.current()['contact_rule'], self.current()['services'][0]['meetings'][-1]), (RULE, 'chat'))

    def test_a_website_that_lacked_a_line_already_may_save_everything_else(self):
        offered = older()
        chat(offered)
        self.with_pack(older(), self.without(*LACKING), then=offered)
        self.accepted(self.save(notice))
        # The way it lacks already may also be taken off and changed; another new one is still refused.
        self.refused(self.save(whatsapp, session=self.owner))
        self.accepted(self.save(lambda settings: settings['services'][0].update(meetings=list(OLDER_WAYS)), action='fees.save'))
        self.refused(self.save(chat, action='fees.save'))

    def test_the_newest_pack_is_the_one_that_counts(self):
        self.with_pack(older(), self.pack)
        self.db.value(self.loading(self.without('chat')))
        self.refused(self.save(chat, action='fees.save'))

    def test_a_website_without_a_pack_sends_nothing_and_saves_everything(self):
        self.db.sql('DELETE FROM appointment_system.message_packs;')
        self.use(older())
        self.accepted(self.save(chat, action='fees.save'))

    def test_a_pack_and_a_save_at_the_same_moment_never_both_pass(self):
        """The current pack has the words; an older one without them is loaded while the chat is switched on. Whoever is first
        is kept, the other is refused."""
        lacking = self.without('chat')
        for first in ('pack', 'save'):
            with self.subTest(first=first):
                self.with_pack(older(), self.pack)
                save = self.saves(chat, 'fees.save')

                def load():
                    return self.db.sql(self.loading(lacking), check=False)
                answers = dict(zip(('pack', 'save') if first == 'pack' else ('save', 'pack'), self.in_order(
                    SETTINGS, *((load, save) if first == 'pack' else (save, load)))))
                newest = self.db.value('SELECT pack FROM appointment_system.message_packs ORDER BY revision DESC LIMIT 1;')
                if first == 'pack':
                    self.refused(answers['save'])
                    self.assertEqual(newest['digest'], lacking['digest'], answers['pack'].stderr)
                else:
                    self.accepted(answers['save'])
                    self.assertEqual(newest['digest'], self.pack['digest'])
                    self.assertIn('message pack missing formats.en.forms.meetingChat', answers['pack'].stderr)
                self.assertEqual(self.db.value(MISSING.format(pack=literal(newest), document=literal(self.current()))), [])


class OwnFeesTakenOff(SavesFixture):
    def fees(self, name='asha-long'):
        return next(item for item in self.current()['services'] if item['id'] == name).get('fees')

    def put(self, name, value):
        def change(settings):
            service = next(item for item in settings['services'] if item['id'] == name)
            if value == 'left out':
                service.pop('fees', None)
            else:
                service['fees'] = value
        return change

    def test_a_client_s_key_and_the_team_take_the_last_one_off(self):
        for name, session in (('a client', self.owner), ('the team', self.master)):
            with self.subTest(name):
                self.use(self.document)
                self.assertEqual(self.fees(), {'chat': LONG_CHAT})
                self.accepted(self.save(self.put('asha-long', None), action='fees.save', session=session))
                self.assertIsNone(self.fees())
                self.assertNotIn('fees', next(item for item in self.current()['services'] if item['id'] == 'asha-long'))
                # Said again, and for a service that never had one: nothing to change is no fault.
                self.accepted(self.save(self.put('asha-first', None), action='fees.save', session=session))
                # And a new one can be given again.
                self.accepted(self.save(self.put('asha-long', {'phone': 90000}), action='fees.save'))
                self.assertEqual(self.fees(), {'phone': 90000})

    def test_a_client_that_leaves_them_out_keeps_them(self):
        def change(settings):
            self.put('asha-long', 'left out')(settings)
            settings['services'][0]['pricing']['amount_paise'] += 1000
        self.accepted(self.save(change, action='fees.save', session=self.owner))
        self.assertEqual(self.fees(), {'chat': LONG_CHAT})

    def test_it_is_a_change_of_a_fee_and_needs_that_key(self):
        reader = Session(Person('client_staff'))
        read = self.room('website.read')
        self.put('asha-long', None)(read['settings'])
        answer = self.send(reader, 'fees.save', {'operation_id': str(uuid4()), 'reason': 'Changed from the room',
                                                 'revision': read['revision'], 'settings': read['settings']})
        self.assertEqual(answer.status_code, 403, answer.text)
        self.assertEqual(self.fees(), {'chat': LONG_CHAT})


if __name__ == '__main__':
    import unittest
    unittest.main()

"""`owner_refunds` in Python (2.0.0-rc.7, 094; contract `docs/room-plug.md` §15.2, §15.3), without a database: with the
setting on, a client owner's key that holds `payments.see` reads and closes the refunds and cancels before the start,
as the master does; every other key, and every key while it is off, is answered exactly as before. `plug_open`'s word
(`refunds`) is the only one Python goes by. The same through the logins and leases: `test_sql_owner_refunds.py`."""
from types import SimpleNamespace
from unittest import TestCase

from appointment_system import plug_actions as part_a, plug_actions_b as part_b
from appointment_system.plug_features import OWNER_REFUNDS, PLUG_FEATURES
from .test_plug_actions import BODIES, FORMS, Handlers
from .test_plug_catalogue_b import BODIES as BODIES_B

MEANT = {'code': 'ok', 'state': 'confirmed', 'cancellation': {
    'rule': 'refund_then_move', 'hours': 24, 'full_until': None, 'free_move': True,
    'if_customer': {'verdict': 'refund', 'refund_paise': 60000}, 'if_provider': {'verdict': 'new_time_or_refund', 'refund_paise': 60000},
    'ended_by': {'at': '2030-01-01T00:00:00Z', 'asked_by': 'visitor'}}}
CANCELLED = {'code': 'cancelled', 'revision': 3, 'policy_guidance': 'staff_decision', 'did_not_take_place': False,
             'verdict': 'refund', 'refund_paise': 60000, 'email': True}
# Who does not work the refunds: a client's key where the setting is off, and a team member's key always.
OTHERS = (('client_owner', False), ('client_staff', False))


class Who(TestCase):
    def test_the_master_and_a_client_s_key_the_database_says(self):
        for role, refunds, works in (('master', False, True), ('client_owner', True, True), *((r, on, False) for r, on in OTHERS),
                                     ('client_owner', None, False), ('client_owner', 'true', False), ('client_owner', 1, False)):
            with self.subTest(role=role, refunds=refunds):
                self.assertIs(part_a._refunds(SimpleNamespace(claims=SimpleNamespace(rol=role), refunds=refunds)), works)


class Hello(Handlers):
    def test_the_feature_is_named_only_while_the_setting_is_on(self):
        for on in (True, False, None, 'true'):
            with self.subTest(on=on):
                self.company.answers['plug_hello_facts'] = {'format': 3, 'provider_word': {'en': 'Advisor'}, 'booking_enabled': True,
                                                            'owner_refunds': on}
                features = self.run_action('plug.hello')[1]['features']
                self.assertEqual(features, sorted(PLUG_FEATURES | ({OWNER_REFUNDS} if on is True else set())))


class Reading(Handlers):
    def test_what_a_cancellation_means_is_read_whole(self):
        for action, form, name in (('bookings.detail', None, 'studio_appointment_detail'), ('bookings.find', None, 'studio_booking_by_number'),
                                   ('bookings.find', 0, 'studio_booking_lookup')):
            body = None if form is None else FORMS[action][form]
            for answers in (self.company.answers, self.store.answers):
                answers[name] = MEANT
            with self.subTest(action=action, form=form):
                whole = self.run_action(action, body, role='master')[1]
                self.assertIn('if_customer', whole['cancellation'])
                self.assertEqual(self.run_action(action, body, role='client_owner', refunds=True)[1], whole)
                for role, refunds in OTHERS:
                    if role == 'client_staff' and form is not None:
                        continue  # a team member's search is `plug_actions_staff`'s
                    told = self.run_action(action, body, role=role, refunds=refunds)[1]
                    self.assertFalse({'if_customer', 'if_provider', 'ended_by'} & set(told['cancellation']))

    def test_home_and_payments_show_the_refunds_to_make(self):
        answer = {'code': 'ok', 'booking': {'enabled': True}, 'providers': [], 'items': [
            {'kind': kind} for kind in ('refund_to_make', 'payment_case', 'payment_account', 'google', 'direct_unguarded', 'inside_closed_time')]}
        for features, refunds, kinds in (
                (None, False, ['refund_to_make', 'payment_case', 'payment_account', 'google', 'direct_unguarded', 'inside_closed_time']),
                ({'bookings.see', 'payments.see'}, True, ['refund_to_make', 'payment_case', 'inside_closed_time']),
                ({'payments.see'}, True, ['refund_to_make', 'payment_case']), ({'bookings.see'}, True, ['inside_closed_time']),
                ({'bookings.see', 'payments.see'}, False, ['inside_closed_time'])):
            with self.subTest(features=features, refunds=refunds):
                self.assertEqual([item['kind'] for item in part_b.state_for(answer, features, refunds)['items']], kinds)

    def test_the_payments_screen_s_to_do(self):
        listed = {'code': 'ok', 'to_do': {'refunds': [{'reference': 'r'}], 'cases': []}, 'figures': {}, 'items': [], 'next_cursor': None}
        self.company.answers['plug_payments'] = listed
        def read(role, refunds):
            return part_b.HANDLERS['payments.list'](self.context('payments.list', {}, role=role, refunds=refunds))
        self.assertEqual(read('master', False), (200, listed))
        self.assertEqual(read('client_owner', True), (200, listed))
        self.assertEqual(read('client_owner', False), (200, {name: value for name, value in listed.items() if name != 'to_do'}))


class Closing(Handlers):
    def test_every_way_of_closing_reaches_the_engine_only_for_who_works_them(self):
        ways = ((BODIES['payments.done'], 'studio_inbox_refund_verified', 'refund_verified'),
                (FORMS['payments.done'][0], 'studio_inbox_resource_reviewed', 'resource_reviewed'),
                (FORMS['payments.done'][1], 'studio_inbox_payment_kept', 'payment_kept'),
                (BODIES_B['payments.done'], 'plug_refund_close', 'refund_closed'))
        for body, name, code in ways:
            self.company.answers[name] = {'code': code}
            for handler in (part_a.HANDLERS['payments.done'], part_b.HANDLERS['payments.done']):
                if handler is part_a.HANDLERS['payments.done'] and body['kind'] == 'refund_owed':
                    continue
                with self.subTest(kind=body['kind'], handler=handler.__module__):
                    for role, refunds in (('master', False), ('client_owner', True)):
                        self.company.calls.clear()
                        answered = handler(self.context('payments.done', body, role=role, refunds=refunds))
                        self.assertEqual((answered, self.names()), ((200, {'code': code}), [name]))
                    self.company.calls.clear()
                    for role, refunds in OTHERS:
                        with self.assertRaises(part_a.PlugRefused) as refused:
                            handler(self.context('payments.done', body, role=role, refunds=refunds))
                        self.assertEqual((refused.exception.code, refused.exception.status), ('not_allowed', 403))
                    self.assertEqual(self.company.calls, [])


class Cancelling(Handlers):
    def setUp(self):
        super().setUp()
        for answers in (self.company.answers, self.store.answers):
            answers['studio_appointment_cancel'] = CANCELLED

    def cancel(self, asked_by=None, **options):
        body = BODIES['bookings.cancel'] | ({} if asked_by is None else {'asked_by': asked_by})
        return self.run_action('bookings.cancel', body, **options)

    def test_a_client_who_works_the_refunds_names_her_customer_or_the_person_booked(self):
        for word in ('visitor', 'provider'):
            with self.subTest(word=word):
                self.assertEqual(self.cancel(word, role='client_owner', refunds=True), (200, CANCELLED))
                self.assertEqual(self.company.calls[-1][1][-1], word)
        self.company.calls.clear()
        for word in ('client', 'support', 'someone'):
            with self.subTest(word=word):
                self.refused('not_allowed', 403, 'bookings.cancel', BODIES['bookings.cancel'] | {'asked_by': word},
                             role='client_owner', refunds=True)
        self.assertEqual(self.company.calls, [])

    def test_without_the_word_the_database_decides(self):
        """After the start it may be left out; before it the engine says `invalid_change`."""
        self.assertEqual(self.cancel(role='client_owner', refunds=True), (200, CANCELLED))
        self.assertEqual(self.company.calls[-1][0].count('%s'), 7)
        self.company.answers['studio_appointment_cancel'] = {'code': 'invalid_change'}
        self.assertEqual(self.cancel(role='client_owner', refunds=True), (422, {'code': 'invalid_change'}))

    def test_every_other_client_is_told_only_what_it_was(self):
        told = {name: CANCELLED[name] for name in ('code', 'revision', 'policy_guidance', 'did_not_take_place')}
        for role, refunds in OTHERS:
            with self.subTest(role=role):
                self.assertEqual(self.cancel(role=role, refunds=refunds), (200, told))
                self.refused('not_allowed', 403, 'bookings.cancel', BODIES['bookings.cancel'] | {'asked_by': 'visitor'},
                             role=role, refunds=refunds)

"""The customer cancels her own booking (088; plan chunk 12 section 3.7): `POST /api/booking/cancel`.

Only where the website lets customers cancel (`self_cancel`), and only with a proof that reaches this very booking: the
private link's signed token (booking_link.py), or a one-time code's grant with the booking's reference (booking_lookup.py).
A name and a number are never enough. The page sends back what it showed (the booking's revision, what happens to the money
and the amount); the database judges the proof, the rule and those three again under the booking's lock, and either cancels
exactly that or changes nothing and says what is true now.

`operation_id` is the page's own: sent again after a lost answer it gives the same answer and cancels nothing twice. The
refund itself is made by a person, so no answer here says that money was returned, and none says who else changed anything
(RD-49).
"""
from typing import Literal
from uuid import UUID

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .access import AccessDenied
from .booking_link import proven, unavailable
from .booking_lookup import cancel_offer, guard, page_context, selected
from .connection import StorageUnavailable

PATH = '/api/booking/cancel'
REFUNDS = ('full', 'none', 'talk', 'nothing_paid')
# The refusals and their statuses; `link_unavailable` is the private link's own answer.
STATUS = {'cancel_changed': 409, 'cancel_closed': 409, 'request_conflict': 409, 'booking_not_found': 404,
          'lookup_expired': 410, 'context_expired': 403, 'invalid_request': 422}
PROOFS = ({'token'}, {'grant', 'request_id'})


class CancelBooking(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    operation_id: UUID
    revision: int = Field(ge=1, le=2147483646)
    refund: Literal['full', 'none', 'talk', 'nothing_paid']
    amount_paise: int = Field(ge=0, le=2147483647)
    token: str | None = Field(default=None, min_length=1, max_length=200)
    grant: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')
    request_id: UUID | None = None

    @field_validator('operation_id', 'request_id', mode='before')
    @classmethod
    def identifier(cls, value):
        return selected(value)

    @model_validator(mode='after')
    def one_proof(self):
        given = self.model_fields_set & {'token', 'grant', 'request_id'}
        if given not in PROOFS or any(getattr(self, name) is None for name in given):
            raise ValueError('Use one proof of the booking.')
        return self


def refused(code):
    return JSONResponse({'code': code}, STATUS[code])


def answer(value):
    """The database's answer, member by member; anything else is storage unavailable, never passed on."""
    code = value.get('code') if type(value) is dict else None
    if code == 'link_unavailable':
        return unavailable()
    if code == 'cancelled':
        if (type(value.get('revision')) is not int or value.get('refund') not in REFUNDS
                or type(value.get('amount_paise')) is not int or type(value.get('email')) is not bool):
            raise StorageUnavailable()
        return {name: value[name] for name in ('code', 'revision', 'refund', 'amount_paise', 'email')}
    if code == 'cancel_changed':
        if type(value.get('booking_revision')) is not int:
            raise StorageUnavailable()
        return JSONResponse({'code': code, 'cancel': cancel_offer(value.get('cancel')),
                             'booking_revision': value['booking_revision']}, STATUS[code])
    if code not in STATUS:
        raise StorageUnavailable()
    return refused(code)


def add_cancel_route(app, store, settings, verified_address, *, phone_code_keys=None, link_keys=None, wake=None):
    """`phone_code_keys` and `link_keys` as the lookup's and the link's routes take them; without a proof's keys no such
    proof can be good."""
    admitted = guard(store, settings, verified_address)
    context = page_context(store, settings)

    @app.post(PATH)
    def cancel(request: Request, body: CancelBooking):
        refusal = admitted(request)
        if refusal is not None:
            return refusal
        try:
            page = context(request)
        except AccessDenied:
            return refused('context_expired')
        epoch = request.state.booking_activation_epoch
        if body.token is not None:
            link = proven(store, link_keys, body.token, epoch)
            if link is None:
                return unavailable()
            proof = (str(link[0]), link[1]['link_epoch'], None, None)
        elif phone_code_keys is None:
            return refused('lookup_expired')
        else:
            proof = (None, None, phone_code_keys.grant_digest(page, body.grant), str(body.request_id))
        value = store.booking_cancel(str(body.operation_id), proof, page, body.revision, body.refund, body.amount_paise, epoch)
        result = answer(value)
        if type(result) is dict and wake is not None:
            # As after the staff's cancel: the messages, the calendar and the records go out at once. The cancel is
            # saved whatever happens here; the worker's own schedule takes them up as well.
            try:
                wake.publish()
            except Exception:
                pass
        return result

"""Website guard with fresh signed reads; ordinary site and enquiries do not depend on Neon.

While booking is off every booking address answers 404. One exception (088): where customers cancel by themselves
(`self_cancel`), "My booking" stays open, because a customer must be able to cancel in time whatever the website sells
today. `MyBooking` asks the database whether it does; a website without the setting, a reader that is missing and a read
that fails all answer the same 404 as before.
"""
import re
import time
from fastapi.responses import JSONResponse
from .service_control import ControlError
from .surfaces import classify

HEADERS={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
         "X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"}


# "My booking", by its exact addresses: the private link, the one-time code, the cancel, and the page's own context.
MY_BOOKING=frozenset({"/api/booking/link","/api/booking/lookup/start","/api/booking/lookup/resend","/api/booking/lookup/check",
                      "/api/booking/lookup/list","/api/booking/cancel","/api/checkout-context"})
# The activation a page context made while booking is off belongs to: none (088's api_create_context).
NO_ACTIVATION="00000000-0000-0000-0000-000000000000"


class MyBooking:
    """Whether "My booking" stays open while booking is off (`my_booking_open`, 088), read at most once every `seconds`
    per process. It only opens the address: the database admits every request again under its own locks."""
    def __init__(self,store,*,seconds=5,clock=time.monotonic):
        self.store=store;self.seconds=seconds;self.clock=clock;self.value=False;self.until=None

    async def open(self):
        if self.until is None or self.clock()>=self.until:
            from starlette.concurrency import run_in_threadpool
            try:value=await run_in_threadpool(self.store.my_booking_open) is True
            except Exception:value=False  # unreadable is closed, as before this setting existed
            self.value=value;self.until=self.clock()+self.seconds
        return self.value


class BookingVisibility:
    def __init__(self,app,reader,my_booking=None):
        self.app=app;self.reader=reader;self.my_booking=my_booking

    async def still_open(self,path):
        return path in MY_BOOKING and self.my_booking is not None and await self.my_booking.open()

    async def __call__(self,scope,receive,send):
        if scope["type"]!="http":return await self.app(scope,receive,send)
        path=scope["path"];kind=classify(path)
        state_path=path in ("/api/service-state","/api/service-state/probe")
        if kind=="invalid":
            return await JSONResponse({"code":"invalid_address"},400,headers=HEADERS)(scope,receive,send)
        if kind!="booking" and not state_path:
            return await self.app(scope,receive,send)
        if state_path and scope["method"] not in ("GET","HEAD"):
            return await JSONResponse({"code":"method_not_allowed"},405,headers=HEADERS)(scope,receive,send)
        try:
            if self.reader is None:raise ControlError("projection_configuration")
            if path=="/api/service-state/probe":
                nonces=[value.decode("ascii") for name,value in scope["headers"] if name.lower()==b"x-booking-state-nonce"]
                if len(nonces)!=1 or not re.fullmatch(r"[a-f0-9]{64}",nonces[0]):
                    return await JSONResponse({"code":"invalid_probe"},400,headers=HEADERS)(scope,receive,send)
                attested=await self.reader.attestation(nonces[0])
                return await JSONResponse(attested,headers=HEADERS)(scope,receive,send)
            state=await self.reader.read()
        except (ControlError,UnicodeError):
            code,status=("booking_unavailable",404) if kind=="booking" else ("state_unavailable",503)
            return await JSONResponse({"code":code,"enabled":False},status,headers=HEADERS)(scope,receive,send)
        if state_path:
            return await JSONResponse({"enabled":state["enabled"],"activation_epoch":state["activation_epoch"]},headers=HEADERS)(scope,receive,send)
        off=state["enabled"] is not True
        if off and not await self.still_open(path):
            return await JSONResponse({"code":"page_unavailable"},404,headers=HEADERS)(scope,receive,send)
        # Off: no activation admits it; the mark is this guard's own, and only "My booking" reads it.
        scope.setdefault("state",{}).update(booking_activation_epoch=None if off else state["activation_epoch"],
                                            my_booking_while_off=off)
        denied=False
        async def current_send(message):
            nonlocal denied
            if denied:return
            if message["type"]=="http.response.start":
                # A request may have committed before OFF, but its public
                # booking response must not escape after that transition.
                try:
                    latest=await self.reader.read()
                    visible=((not off and latest["enabled"] is True and latest["activation_epoch"]==state["activation_epoch"])
                             or await self.still_open(path))
                except (ControlError,UnicodeError):visible=False
                if not visible:
                    denied=True
                    return await JSONResponse({"code":"page_unavailable"},404,headers=HEADERS)(scope,receive,send)
            await send(message)
        return await self.app(scope,receive,current_send)

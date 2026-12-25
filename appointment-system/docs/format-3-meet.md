# Google Meet on her own calendar under settings format 3

Migration 046 (version 2.0, part P2, chunk 04 part A) with the Python adapters `provider_calendar.py` and `provider_meeting.py`; her readiness and the Sheets rule in migration 047 and an edit of 042 (chunk 04 part B, built in the first installation's session 3.1). Specification (the team's format 3 specification, outside this package): S5, S12, S13 and S16; owner decision D-69 (her Meet, on her calendar, with her as host). The visitor's booking contract is in [format-3-booking.md](format-3-booking.md) and the staff side (move, cancel) in [format-3-staff-and-interests.md](format-3-staff-and-interests.md); neither is repeated here. The clinic doctors' in-person copies, which share the map and the consent routes, are in [private-resource-calendars.md](private-resource-calendars.md).

Under a saved format 3 document with `meeting: google_meet`, every confirmed booking's Google Meet is made on **her** declared Google Calendar, with her account as organizer and host. Moves, cancellations and the owner's contact corrections remove her old event and, except for a cancellation, make a new one. **The owner's calendar is never used for a format 3 booking**, not even as a fallback (factory rule 8.1): a missing calendar ends in attention, never on another calendar. v1 and v2 requests and answers are unchanged.

## What is declared where

| What | Where | Rule |
| --- | --- | --- |
| Her calendar address | the installation's private calendar map `resource_calendars`: `{"<provider id>": "<her email>"}` | Checked by `resource_calendar_map_valid` (046:18-38): each key is a provider id of the format 3 document being judged, in **any** status (draft, active or archived; providers are never removed, S5, so a saved map stays valid after every later save); each value is a lowercase address equal to `resource_notifications.<id>`; all values unique; at most 100; an empty map is valid. The meeting kind is not checked. Version 2 keeps exactly its rule (in person, ids from `resources`); version 1 never has a map. |
| Who may be mapped | the database only (D17) | Every caller judges against the document it is given or the saved one (`current_business()`): `configure_installation`, `configure_resource_calendars` and both owner saves. Python checks only the map's form and the address rule (`settings.py:393-401`) and **no** membership on version 3 (`configuration.py:32-39`), so an astrologer added by a save after installation never stops the process from starting. |
| Her Google OAuth client and declared owner | host secret `BOOKING_GOOGLE_RESOURCES` (`google_resources.py:40-72`) | Its `resources` entry `calendar_<id>` names `owner_email` (must equal the map), `active_client` and `retained_clients`. The database row in `google_resources` is written from the same entry by `tools/setup.py connect-google` (2.0.0-rc.3) → the owner-only `configure_google_resources` (040:138-167), which refuses an owner other than the map's. |
| The key that seals her grant | host secret `BOOKING_GOOGLE_RESOURCE_KEYS` (`google_resources.py:69-72`) | The grant is encrypted at rest (`ResourceCipher`); no token is ever in a file or a log. |
| Her address in the committed project file | the word `BOOKING_PERSON_EMAILS` in both maps; the protected value of that name holds `{"<provider id>": "<her email>"}` | The file may be public, so it names no person. The one loader (`configuration.with_private_addresses`) puts the address in before anything reads the maps; the database's stored copy keeps the address itself ("The people's addresses" in [contained-setup.md](contained-setup.md)). |
| Adding her after installation | `tools/setup.py connect-person` (2.0.0-rc.3) → SQL `connect_person` (089) | Her notice address and her calendar address together, for one person at a time: "Connecting a person after installation" below. |
| Adding a map while installing a new release | the owner set-up step `tools.setup.configure_resource_calendars(connection, installation, expected_profile=…, expected_worker=…, new_worker=…)` (`tools/setup.py:62-102`) → SQL `configure_resource_calendars` (042:387-420) | Booking closed (`enabled` and `requested_enabled` both off), the expected installation and worker digests, nothing outside the map changed, no live lease. Entries are append-only: an existing owner can be neither removed nor changed, so old events keep their owner for clean-up. The full closed procedure is "Supported closed cutover" in [private-resource-calendars.md](private-resource-calendars.md). |

Internal names (never shown): her Google resource is `calendar_<id>` and her grant role `doctor-<id>` (`google_oauth.py:47-55`; SQL `google_resource_owner` and `google_resource_role`, 040:24-38). A doctor grant never becomes a staff or company sign-in and never reaches Drive.

### Connecting a person after installation (version 2.0.0-rc.3, migration 089)

A person added to the settings of an installed website gets her two private addresses with one step: the address her notices go to (`resource_notifications`) and the address of her Google Calendar (`resource_calendars`). Both are saved or neither, and they must be the same address (the map's rule, above). No Google account is touched by this step: the whole way to a working Google Meet link is "From a new person to a working Google Meet link" below.

From the project folder, with `BOOKING_MIGRATION_DATABASE_URL` (the owner's address, as for the other set-up steps), `BOOKING_PERSON_NOTICE_EMAIL` and `BOOKING_PERSON_CALENDAR_EMAIL` in the protected process environment, and `BOOKING_PERSON_EMAILS` when the project file marks people already:

```
python appointment-system/tools/setup.py connect-person --person asha --dry-run
python appointment-system/tools/setup.py connect-person --person asha --reason "Asha takes video consultations"
```

The first line checks everything on the real database and takes all of it back; the second does it. The addresses are read only from the environment, never printed and never written into the project file: her two entries there become the word `BOOKING_PERSON_EMAILS`, also where the file named her address before. Other people's entries stay as the file has them. `--person` is her id in the settings; `--reason` (5–300 characters, no address in it) is kept with the booking switch's records and has a standard text when left out.

**Booking is closed for a moment.** When it was on, the step switches it off, saves the two addresses and asks for it back on, all in one transaction; a refusal leaves it as it was. Booking opens again once the worker has published that: within about a minute when `BOOKING_WAKE_KEY` is in the environment too, otherwise at the worker's next turn. Booking that was off stays off. While a customer is paying the step refuses, so choose a quiet moment.

| Answer | Meaning |
| --- | --- |
| `connected` | both addresses are saved; `booking` is `reopening`, or `untouched` when it was off; `project_file_written` says whether `appointment-settings/project.json` was rewritten, with the word in place of her address; `follow` lists what is left (below) |
| `unchanged` | she already had exactly these addresses: booking was not closed; the project file is brought in line when it was not |
| `would_connect` | a dry run: it would connect her; nothing changed |
| `setup_payment_under_way` | a customer is paying at this moment, and closing booking would give up the time held for that payment. Nothing was changed; run it again in a quarter of an hour (a held time lasts ten minutes) |
| `setup_value_missing` | the value named in `value` is not in this terminal's environment; no database was opened |
| `setup_person_unknown` | no active or draft person of the saved settings has this id |
| `setup_person_address_missing`, `setup_person_address_invalid` | one of the two values is absent, or is not a plain address in small letters |
| `setup_person_addresses_differ` | the two values are not the same address |
| `setup_person_calendar_saved` | her calendar is already saved with another address. A saved calendar never changes (old meetings are removed from it); a change of owner needs its own planned step |
| `setup_person_address_taken` | the address is another person's calendar |
| `setup_person_limit` | the website already holds 100 people's addresses |
| `setup_reason_invalid` | the reason is too short, too long or holds a line break |
| `setup_person_refused` | the database refused the two addresses together with what it already holds; nothing was saved |
| `setup_project_file_unverified` | both addresses are saved, but the rewritten project file did not read back: run the same command again |
| `setup_person_emails_missing`, `setup_person_emails_invalid`, `setup_person_emails_differ` | `BOOKING_PERSON_EMAILS` in this terminal does not fit the project file, or names another address for her than the two values; the message says which person ([contained-setup.md](contained-setup.md)). Nothing was changed. A second run for her needs the value here, because the file marks her by then |
| `setup_installation_mismatch` | the project file and the database differ in something else than this person's two addresses |

A person who had a notice address but no calendar may get a new address for both here.

**What is left** (`follow`) are steps 4 to 8 of the list below.

### From a new person to a working Google Meet link

The whole way, in order. "The operator" is whoever holds the website's hosting and the database owner's login; "the room" is the team's own control room, through which people sign in ([room-plug.md](room-plug.md)). For a website whose first Google connection already works, step 1 is done and step 5 only gains one entry.

1. **Google's console, once for each website** (the operator, at `console.cloud.google.com`, signed in as the account that owns the Google project):
   1. turn on the **Google Calendar API** for the project;
   2. fill in the consent screen (name, support address, the website's address), audience **External**, with the three permissions of "How she connects", and set its publishing status to **In production**. While it says "Testing", only the listed test users can approve and every approval ends after 7 days, which closes the person's booking;
   3. make an OAuth client of the type **Web application**: authorised JavaScript origin `<origin>`, authorised redirect address `<origin>/api/company/resources/callback`, both exactly the website's own address. Its id and secret go into step 5.

   Until Google has verified the project, it may first show the person an "unverified app" page (she continues past it), and at most 100 people can approve; verification is asked for on the same consent screen.
2. **The person in the settings.** She is added as a person (draft or active) and saved in the room; `--person` below is her id there. On a format 3 website, Google Meet is one of the ways she offers.
3. **Her two addresses in the database** (the operator): `connect-person`, first with `--dry-run` (above). Booking closes for a moment and comes back by itself. Her address must be a Google account that owns its own calendar.
4. **Her address on the hosting, then the project file** (the operator), in this order and straight away:
   1. on the hosting's production environment, `BOOKING_PERSON_EMAILS` gains her: one line, `{"<her id>": "<her address>"}`, with everybody the project file marks;
   2. the same line as the secret `BOOKING_PERSON_EMAILS` of the website's repository (Settings, Secrets and variables, Actions, the Secrets tab; never the Variables tab), and check that the two backup workflows in `.github/workflows/` are this release's, which hand it on ([upgrade-2x.md](upgrade-2x.md), step 1);
   3. with the same line in the terminal's environment, `python appointment-system/tools/setup.py check` answers `complete`: the value, the file and the database say the same;
   4. commit `appointment-settings/project.json` and publish the website again.

   The value comes first because the file names no address, only the word: published without her in the value, the website does not start and the daily copy refuses. Until the new publication runs, a notice to her new address, or the calendar copy of an in-person booking of hers, stops for attention in the staff inbox (retry it there afterwards). From now on every tool that reads the project file needs the line in its environment.
5. **Her entry on the hosting** (the operator), only once step 4 is live, because the website refuses the whole value while the file does not name her, and with it every person's calendar. In `BOOKING_GOOGLE_RESOURCES`, `resources` gains
   `"calendar_<her id>": {"owner_email": "<the same address>", "active_client": "<client id>", "retained_clients": ["<client id>"]}`,
   the client being one of the value's own `clients` (kind `web`). A website's first person also needs `BOOKING_GOOGLE_RESOURCE_KEYS`, `BOOKING_GOOGLE_CLIENT_ID`, `BOOKING_GOOGLE_CLIENT_SECRET` and `BOOKING_GOOGLE_TOKEN_KEYS`. Publish again, so the website runs with the new value.
6. **The same entry in the database** (the operator): `connect-google`, first with `--dry-run` (below), with the line of step 4 in the terminal's environment. Booking may stay on. From here the room shows her calendar as not connected.
7. **Her approval link** (the team, in the room): the website's page, Website, connections, "Copy the link" beside her calendar (the plug's `connections.link`). Only the team's own key can make the first link; a client's or a person's own key can only renew a calendar that worked before and stopped. The link is on the website itself, `<origin>/company/google-repair#connect=…`, works once and lives ten minutes, and ends early when the team member who made it signs out. Send it when she is ready to open it.
8. **She approves** (the person): she opens the link, presses "Approve with Google", signs in at Google with exactly the address of step 3, and allows all three permissions, in that one browser and within the ten minutes. The page then says "Your approval was received. You can close this page."; with any other account, or a permission left unticked, it says the approval was not saved, and step 7 starts again with a new link.
9. **It works** when the room shows her calendar as working (if it says the approval waits to be finished, press "Finish" there). Her online booking opens by itself where nothing else keeps it closed ("Her booking follows her Google connection"), and a confirmed Google Meet booking gets its link on her calendar.

### `connect-google` (version 2.0.0-rc.3)

From the project folder, with `BOOKING_MIGRATION_DATABASE_URL` and the hosting's own `BOOKING_GOOGLE_RESOURCES` and `BOOKING_PERSON_EMAILS` in the protected process environment (never on the command line; `BOOKING_GOOGLE_RESOURCE_KEYS` is not needed and not read):

```
python appointment-system/tools/setup.py connect-google --person asha --dry-run
python appointment-system/tools/setup.py connect-google --person asha
```

It reads the value with the website's own parser, so what it accepts the website accepts too, takes her entry alone, and writes her row of `google_resources`. No address, client id or key is ever printed. **Booking does not need to be closed**, for a first row or a change: the row alone opens nothing and closes nothing (readiness reads the grant, `public_read_provider_ready`), no job is queued, the public read keeps its revision, and a saved approval stays in force.

| Answer | Meaning |
| --- | --- |
| `connected` | her row is written; `follow` names her approval while she has none, and is empty when a saved approval stays |
| `unchanged` | the database already had the same address and clients (in any order) |
| `would_connect` | a dry run: it would write her row; nothing changed |
| `setup_google_person_unknown` | the project file has no calendar address for this id: `connect-person` first, and run this from the project file it rewrote |
| `setup_google_connection_missing` | `BOOKING_GOOGLE_RESOURCES` is not in the environment |
| `setup_google_entry_missing` | the value has no entry `calendar_<id>` |
| `setup_google_address_missing`, `setup_google_address_differs` | her entry names no `owner_email`, or another one than the saved calendar address |
| `setup_google_connection_invalid` | the website itself would refuse the value: another installation or environment, an unknown or non-web active client, a member too many, or another person's entry that does not fit |
| `setup_google_client_needed` | her saved approval was given to a client that the entry no longer retains: keep that client in `clients` and `retained_clients` (a new client becomes `active_client` beside it) |
| `setup_google_refused` | the database refused the entry; nothing was saved |
| `setup_installation_mismatch` | the project file and the database are not the same installation: `connect-person` has not run, or another file is here |

It is for a person's calendar only. The website's own `calendar` and the two spreadsheets' rows still have no command (a website moved from 1.x brings them along).

**A website without the spreadsheets** (092, version 2.0.0-rc.4). Every confirmed, moved, corrected or cancelled booking and every enquiry is copied into the client's and the team's Google Sheet, where the website has them: where `google_resources` holds the row `client_sheet` or `agency_sheet`. Without that row no copy is queued, so nothing waits, nothing fails and nobody is asked to look; the booking or the enquiry itself, its emails and its calendar event are the same. With the row, copies are queued whatever the state of Google's approval, and wait for it. A sheet connected later starts with the bookings and enquiries that come, move or are cancelled from then on.

`connect-person` and the installation's own cutover step queue calendar copies only for **in-person** bookings; the coming chats and audio calls get theirs when she connects her calendar ("Chats and audio calls in her calendar", below). A Meet job queued before her map entry existed has already gone to attention (`google_calendar_binding_invalid`, below); after mapping and connecting her, retry it from the staff inbox (`entry_studio_inbox_retry`, 001:4323ff).

## How she connects

The team starts it in the room; she approves at Google with exactly her declared account, **in one browser** (D14). Steps 7 to 9 above say who does what; this is what happens underneath.

1. **The link.** `connections.link` (the plug; `connect_link_for` in `owner_operations.py`) → `issue_resource_connect_link` (063): the issuing lease alive and fresh, her row of `google_resources` there (without it the answer is `409 google_consent_unavailable`), one link for ten minutes. **Booking does not need to be off**, for a first connection or a renewal.
2. **The approval page.** `/company/google-repair` (the one `/company/*` page left; the website's `vercel.json` sends it to `api/index.py`) posts the link's secret to `POST /api/company/resources/connect-start` (`resource_consent.py`), which starts the attempt, sets the short-lived correlation cookie `__Host-appointment-resource-consent` (10 minutes) and answers Google's address.
3. **Google.** She signs in with her declared account and allows. The three permissions are exactly `openid`, `https://www.googleapis.com/auth/userinfo.email` and `https://www.googleapis.com/auth/calendar.events.owned` (`google_oauth.py`; one calendar resource only).
4. **Callback.** `GET /api/company/resources/callback` consumes the attempt only together with the same browser's cookie, exchanges the code and **stages** the grant. Staging refuses any other Google account and any other set of permissions (`resource_scopes_valid`, 040:48-69).
5. **Installed at once** with the issuing lease's own session (`finish_resource_consent` → `install_resource_grant`, 040:169-196, which checks the account again), and the browser returns to the approval page with `#approved=installed`, `pending` or `failed`. A `pending` one is finished from the room (`connections.finish`).

No session is issued on the way. A team member's own key can renew only her own stopped calendar, never make a first connection (`room-plug.md`, §15.4); a staff login can refresh only `calendar` and `client_sheet` (`claim_google_resource_refresh`, 040:204-205).

## The event

`ProviderMeeting.body` (`provider_meeting.py:153-171`):

| Field | Value |
| --- | --- |
| `id` | the deterministic event id per booking **revision**, `ab` + sha256 (`google_workspace.py:82`) |
| `summary` | the website's label + " · " + the service's name in the document's first language (the snapshot's `name`, 043's `booking_terms_v3`) |
| `description` | "Booking reference: `<request id>`" and "The booking details stay in the website's booking system." |
| `start`, `end` | the booking's times in the booking's time zone |
| `visibility`, `reminders` | `private`; `{useDefault: true}` (her own reminders, D7) |
| `attendees` | `[{email: <visitor's email>}]` when an email was given and it is not her own address (compared without letter case); otherwise `[]`. A malformed email → `google_customer_invalid`. |
| `guestsCanInviteOthers`, `guestsCanModify`, `guestsCanSeeOtherGuests` | all `false` |
| `extendedProperties.private` | installation, project, booking, revision, resource |
| `conferenceData.createRequest` | `{requestId: <event id>, conferenceSolutionKey: {type: hangoutsMeet}}` |

Google never receives the visitor's name, phone, notes or birth details. Google sends no invitation: POST carries exactly `conferenceDataVersion=1` and `sendUpdates=none`, DELETE exactly `sendUpdates=none`, GET nothing (`provider_meeting.py:120-121`); the website's own messages carry the link.

**The confined client** (`provider_calendar.py:21-76`, D9), shared with the in-person copy (`in_person_calendar.py:29`, its requests byte-identical): only her declared events URL (POST) or one `…/events/ab<64 hex>` below it (GET, DELETE); GET, POST and DELETE only; `If-Match` only on DELETE; no query or fragment in the URL; exactly the adapter's parameters, anything else `google_endpoint_invalid`; an 8-second provider timeout; a 256 KB response limit. The grant must have role `doctor-<id>`, her declared email, exactly this one resource and an unexpired access token (`:23-32`).

**Two levels of checking (D18).** She is the host and may edit her event (add a co-host or a guest, change its visibility); Google may return a guest's email in another letter case.

- `validate_created` (`provider_meeting.py:186-203`), while making the meeting: the same id, organizer = her declared email, the same private properties, not cancelled, no `attendeesOmitted`, the same start and end, and the same set of guest emails (compared without letter case, skipping Google's own entry marked `organizer: true` or `self: true`).
- `validate_identity` (`:178-184`), before a delete: id, organizer and private properties only. The real danger there is deleting someone else's event.

**Making it** (`ensure_meeting`, `:205-229`): after the booking's end → `google_appointment_ended`. Otherwise GET by id; on 404 POST; on a 409 GET again; then `validate_created`. Google's conference `pending` → `waiting` (checked again in 15 seconds); `success` with exactly one `https://meet.google.com/xxx-xxxx-xxx` video link → `ready`; anything else → `google_meeting_unavailable` or `google_meeting_invalid`.

**Removing it** (`cancel_meeting`, `:231-246`): 404, 410 or an already cancelled event with the same id → done. Otherwise `validate_identity`, then DELETE with its ETag and `sendUpdates=none`; 412 → `google_event_mismatch`. A cancel never depends on the visitor's email.

## Chats and audio calls in her calendar (093, version 2.0.0-rc.5)

A text chat and an audio call (a format 3 booking whose `meeting` is `chat` or `phone`) stand in her Google Calendar too, as private entries, once her calendar is connected. Nothing about the booking, its emails, its receipt or what the customer sees depends on it: a website whose people never connect a calendar works as before and queues nothing.

- **Where.** On the calendar her Meets are made on: `provider_calendar_resource` (`calendar_<id>`, or the website's own `calendar` for a converted website's `default`), when `google_resources` holds that row with an approval given (`grant_id`). An approval that ended since keeps the copies waiting, like her Meets. `calendar_copy(booking)` decides, for these and for a visit's copy (040, unchanged).
- **What.** The title and description of the message pack for that kind (as for a Meet; the engine's own words without a pack), the booked time, and how she reaches the customer as the place: "WhatsApp chat", "WhatsApp call" or "Phone call", in her message language. Visibility `private`, her usual reminders, no guest, no invitation, no Meet. **Google never receives the customer's name, number, email, notes or birth details**: those stay in the booking system. The adapter is `provider_talk.ProviderTalk`, the Meet adapter with these differences; its POST carries exactly `sendUpdates=none`, and `validate_created` also refuses an entry that is not private, has a guest or a Meet.
- **When.** A confirmed booking queues `booking_calendar` with its snapshot (040's trigger; `calendar_copy_snapshot`: the booking's snapshot and, where the booking has one, `contact_channel`). A move, a corrected contact or a cancellation queues `booking_cancelled` for the old entry, only where one was queued, and the new one where the booking still stands. A move and a new entry are two entries, as a Meet's.
- **Connected later.** Finishing her approval (`finish_resource_consent`) queues the coming confirmed chats and calls of hers that have none; binding the worker (`configure_worker_release`) does the same for every connected calendar, for a website that comes to this release with one. Both hold the bookings' lock alone, so a booking confirmed, moved or cancelled at that moment is not missed, and neither queues anything twice. Past bookings get none. Both also start afresh the entries of coming chats and calls (and the removals of old ones) that wait for a person with `job_attempt_limit` (the approval had ended for longer than the tries last) or `google_calendar_binding_invalid` (an earlier release's worker, which knows no such entry); one that Google itself contradicts keeps waiting for a person.
- **Done** writes the job only: no `meeting_events`, no Sheet row, no email waits for it. A Meet link or `waiting` is refused by the database, and her calendar is checked as for a Meet (A1b).
- **When Google refuses**, the copy stands in the inbox like a failed Meet (`booking_message`, channel `calendar`) and is tried again from there. The booking itself is not touched.

## Which calendar the worker uses

The worker lane `booking_records`, resource `calendar`, is unchanged; only the Python dispatch chooses (`google_delivery.py:18-70`):

- `meeting: in_person` → her private copy (`InPersonCalendar`), as on version 2 (`:31-41`). On format 3 the 040 triggers queue it once the map names her (D15).
- `meeting: chat` or `phone` of a format 3 booking → her private entry (`ProviderTalk`, above), on the calendar and with the checks of the next line; its `meeting` is `chat` or `phone` there.
- Any other calendar job of a format 3 booking (her Meet) → **her calendar only** (`:43-49`). "Format 3" is a snapshot that carries any `settings_version` key, or an installation whose install-time document is version 3 (`format_3`, `booking_format.py`, the one rule the Google Sheets copies use too). `meeting_resource` (`provider_meeting.py:103-115`) then demands: `settings_version` exactly the integer 3, `meeting` `google_meet`, the booking's `resource_id` in the map and equal to the snapshot's, and `calendar_protocol` `v1`; otherwise `google_calendar_binding_invalid`. Her grant is refreshed with `refresh_resource_connection` (`google_access.py:26-51`).
- The owner's adapter refuses any snapshot that carries `settings_version` (`Workspace._owner_booking`, `google_workspace.py:139-143`), both when building a body (`:147`) and at the start of `cancel_meeting` (`:211`), before any request, so not even a read reaches the owner's calendar.
- The database refuses a format 3 Meet outcome without her calendar (046:70-75, A1b): for a calendar job of a booking that is format 3 by its snapshot (`settings_version` 3) **or** by its saved policy (`booking_policies.specification->'version'` 3), and not in person, the states `done`, `waiting` and `obsolete` need the job's `resource_id` to equal the snapshot's and the booking row's, and `calendar_<id>` declared in the map; otherwise the finish answers `false` and writes nothing. `attention` and `failed` stay open. The event id is the same on any calendar, so the database proves the map entry; the dispatch tests prove which calendar Python used.

## Job flow

No new job kind and no change to the functions that queue them. Each new revision gets a new event and **a new link** (one event per booking version: the owner's decision D-101, 16 November 2026; plan D5).

| Event | Jobs (role `calendar`) | Queued by |
| --- | --- | --- |
| Payment confirmed | `booking_calendar` for the revision | 036:490-496 (only when the snapshot's `meeting` is `google_meet`) |
| Staff move | `booking_cancelled` for the old revision with the old snapshot, then `booking_calendar` for the new one | 044:121-126 |
| Staff cancel | unsent jobs of the revision suppressed; `booking_cancelled` with the old snapshot | 039:205-210, reached through 044 |
| The owner's contact correction (`studio_support_change`, action `contact_correction`) | the revision rises; `booking_cancelled` for the old revision, `booking_calendar` for the new one with the corrected email and phone | 038:1279-1288 |

A chat's or a call's jobs are queued by 040's two triggers for the same four events (093).

So correcting only a visitor's phone number replaces her Meet and its link, and a corrected email changes the guest.

**The finish** (`entry_finish_google_delivery`, 046:49-111; apart from the guard, the body of 040:363-419):

- `done` on a create → `meeting_events` row `ready` with the link; two `meeting-ready` Sheet jobs; the visitor's `booking_details` email (with the link) when the visitor gave an email.
- `waiting` → row `waiting`, the job checked again in 15 seconds.
- A create finished after the booking moved or was cancelled → the job is suppressed and her clean-up is queued again (046:88-92); a stale create claimed later is marked `obsolete` (the claim's `obsolete` flag, 001:646) and its event removed.
- `done` on a cancel → the row becomes `cancelled` and its link is cleared.

**What the visitor sees.** The receipt and "My booking" read `booking_receipt_facts` (038:585-630): `preparing`, then `ready` with the current link, `needs_attention`, or `cancelled`. A visitor with an email gets the new link in a separate `booking_details` message after the "rescheduled" or "contact details updated" one; those two carry no link. WhatsApp and SMS come with P4.

## What each failure looks like

`attention` = the job goes straight to `needs_review` (`google_delivery.ATTENTION`, `google_delivery.py:12-15`); `retry` = `retry_wait` with back-off from 15 seconds doubling to one hour (`recovery.py:56-57`), and after 20 attempts (about 13 hours) `needs_review` with `job_attempt_limit` (001:639-641). Any `needs_review` job can be retried from the staff inbox (`entry_studio_inbox_retry`, 001:4323ff; `studio_site_retry`, 068), and since 093 its count of attempts starts afresh then: before, a job that had used up its 20 was set aside again at its next claim, for ever.

| Cause | Code | Result |
| --- | --- | --- |
| No map entry for her, a snapshot that does not match the booking, another calendar protocol, or a grant that does not fit her calendar | `google_calendar_binding_invalid` | attention; no provider call, never the owner's calendar |
| No grant, an expired grant, or the host's Google resources not configured | `google_connection_unavailable` | retry; healed by connecting her |
| Her grant was refused at Google (revoked, password changed) | `google_reconnect_required` (recorded on the grant, answered at every later claim, 040:212, 040:234-238) | retry; healed only by a new consent |
| Another account, wrong permissions or a broken saved grant at refresh | `google_account_mismatch`, `google_permissions_mismatch`, `google_token_invalid`, `google_saved_grant_invalid` | retry |
| Google unreachable, slow, or an unreadable answer | `google_service_unavailable`, `google_response_invalid`, `google_access_unavailable` | retry (a lost write reply is reconciled by the deterministic id) |
| The visitor's stored email is malformed | `google_customer_invalid` | retry |
| The event at her id is not this booking's, or its ETag changed before a delete | `google_event_mismatch` | attention; nothing is overwritten or deleted |
| Google made no Meet, or not exactly one valid Meet link | `google_meeting_unavailable`, `google_meeting_invalid` | attention |
| The booking's end has passed before the meeting was made | `google_appointment_ended` | attention |
| The database refuses the outcome (046's guard, a lost lease, a changed claim) | — | the worker answers `retry`; the lease expires and the job is claimed again |

An event she edited (a co-host, a guest, its visibility) still cancels, because deletes check identity only.

**A cancellation or move for an astrologer whose calendar was never declared** (review R-6, 16 November 2026): its `booking_cancelled` job fails with `google_calendar_binding_invalid` and stays in attention, because there is no event of hers to remove and the owner's calendar is never used. Staff close it by hand in the staff inbox. A new booking can no longer be made while her calendar is not connected (below), so this concerns only a booking confirmed before her calendar was declared.

An expired grant gives nothing at a claim (`grant_expires_at <= now`, 040:211), so such jobs retry; the maintenance lane then marks the grant `google_reconnect_required` and her online booking closes (below).

## What the room shows of her connection on format 3

The website has no page of its own for this since 2.0: the room's Website screen lists each resource that has a row in `google_resources`. The owner's `calendar` is never used for a Meet (D16), except for a converted one-provider website's provider `default` (G7, chunk 02, below).

**Status** (`website.read`, `connections.google`):

- The database's `resource_connection_status` (046:118-133) answers `resource`, `connected`, `reconnect_required` and `spreadsheet_id` for each resource, as before. When the **saved** document is version 3, each `calendar_<id>` item also carries `provider_id` and `names` (her names from the saved document, or `null` if she is not in it). Every other item is unchanged; staff still see only `calendar` and `client_sheet` with the four keys.
- Python adds `label` = "`<her name>` Calendar" and `owner_email` (from the host secret) to each `calendar_<id>` item declared there. Her name is taken from `names` in the install-time document's languages in order, then any other language in sorted order, then her id (`provider_label`, `owner_operations.py`). A pending consent borrows the label of the status item for the same calendar, or her id. v1/v2 labels are unchanged.

## Her booking follows her Google connection (readiness)

Under `meeting: google_meet`, her **online booking is open only while her Meet can be made**. The rule is one function, `public_read_provider_ready(spec, provider)` (042, STABLE; spec S13), inside the read's effective booking (`public_read_bookable`):

- `true` when the document's `meeting` is not `google_meet` (in person or arranged directly needs no connection);
- otherwise `true` only when her resource `calendar_<id>` exists with a grant that is not revoked and whose `last_error_code` is empty or `google_request_failed` (a passing network failure);
- it reads no clock (an expired grant counts until the maintenance lane marks it, below).

**When it closes:** no resource row (never set up), a row with no grant (set up, never connected), a revoked grant, or a grant marked `google_reconnect_required`, `google_account_mismatch`, `google_permissions_mismatch`, `google_token_invalid` or `google_saved_grant_invalid`. **What changes then:** only her own `booking` in the read becomes `false`, and with it `payment` null and her rule "talk" (her page shows her phone, WhatsApp and email); free times and checkout answer `service_unavailable` through `booking_promise`, with no other change to 043; every other astrologer stays as she was. Nothing about calendars, owners, grants or readiness enters the read (S14). **When it opens again:** by itself, once her connection works again: at the next successful consent ("How she connects", above), or at a successful token refresh that clears an earlier error. A grant marked `google_reconnect_required` is never refreshed again (`claim_google_resource_refresh`, 040:212), so only a new consent mends it.

**Who refreshes the read** (spec S16; 047). Each writer recomputes the public read as its **last** step, after its grant row(s), so `public_read_state` is always taken last:

| Writer | When it recomputes |
| --- | --- |
| `finish_resource_consent` | the grant it installed is for a `calendar_*` resource; with booking on or off |
| `finish_google_resource_refresh` | a `calendar_*` resource that was ready became not ready (only `last_error_code` can move it), or a successful refresh made a not-ready one ready again; a `google_request_failed` outcome never refreshes, and on a grant already marked not ready it keeps the stronger code, so a retry that meets only a network failure never reopens her booking; every Sheet resource never refreshes |
| `mark_expired_calendar_connections()` | it marked at least one grant (below) |

`configure_google_resources` creates resource rows without grants, so it cannot change readiness and does not recompute.

**An expired grant becomes a recorded fact.** `mark_expired_calendar_connections()` (owner function, no grant to any login) marks every current, unrevoked grant of a `calendar_*` resource whose `grant_expires_at` has passed, that is not yet marked `google_reconnect_required` and has no token-refresh lease still running, with `last_error_code = 'google_reconnect_required'`. It takes the grants `FOR UPDATE SKIP LOCKED` in id order (a grant another transaction holds, or one with a refresh in flight, is caught on a later turn) and returns how many it marked. The maintenance lane runs it inside `cleanup_temporary_records()`: the caller check, then the wrapper's own entry (the old clean-up, first), then the marking (last), then the entry's answer. **The quiet timer wakes for it:** `recovery_due_work` has one more row, lane `maintenance`, resource `temporary`, due at the earliest of `greatest(grant_expires_at, refresh_lease_until)` among exactly the grants the marking takes (current, unrevoked, unmarked grants of `calendar_*` resources; a running lease delays the due time to its end, so the due row and the marking always agree), so the worker's plan lists the maintenance lane as due at her grant's expiry even when nothing else is due; once marked, the grant is no longer due.

**What the owner sees:** her calendar's status in the room (`reconnect_required`, above) and her contact lines instead of booking on her page, until a new consent.

## A converted one-provider website: provider `default` meets on the website's own calendar (G7, chunk 02; migration 065)

Contract: `docs/format-3-gains.md` section 8. **This overturns D16 for one case only:** on a format 3 website whose saved
document lists the legacy provider `default` (a one-provider 1.x website converted by the move tool, lane G2's 066), that
provider's calendar **is the website's existing `calendar` resource with its `client` role**. The stored grant, its
ciphertext, its owner and its resource list are never changed, so the next booking after the move gets its Meet on
the same calendar with no new approval; `resource_calendars` never lists `default` (065 refuses it in both layers).

- **One name, both layers** (gains section 13): `provider_calendar_resource(provider)` answers `calendar` for `default`,
  `calendar_<id>` otherwise; `calendar_provider(resource)` answers `default` for `calendar` only while the saved format
  3 document lists `default`, the id of `calendar_<id>`, nothing otherwise. SQL hooks of 065; Python twins in
  `google_oauth.py`; vectors `tests/fixtures/format-3-gains/calendar-resource.json`.
- **Where format 3 now uses them** (065, each re-made from its running definition with only that change): readiness
  (`meeting_ready`, through `public_read_provider_ready` and `public_read_promise`), the Meet finish
  (`entry_finish_google_delivery`'s Meet branch; the in-person branch keeps `calendar_<id>`), `plug_providers`,
  `resource_connection_status` (`provider_id: "default"` and its names), `mark_expired_calendar_connections`,
  `finish_resource_consent`, `finish_google_resource_refresh`, the gathered due work's grant-expiry row, and
  `plug_open`'s client-owner approval link (build map request P9; `plug_actions._own_stopped_calendar` uses the
  Python twin).
- **Python:** `meeting_resource` (`provider_meeting.py`) returns `calendar` for a `default` booking, which needs no map
  entry (and a map entry for `default` is refused). `ProviderCalendar` accepts `calendar` **only** for the Meet adapter
  (`legacy_default`), only with the `client` role and the client owner's address, and only with the grant 1.x stored:
  `("calendar",)` or the combined `("calendar", "client_sheet")`; every other resource keeps the exact one-resource
  rule, the private copy never uses `calendar`, and the request guard (the declared owner's events URL only) is
  unchanged, so the wider combined token reaches nothing more. A booking can name `default` only while the saved
  document listed it, and providers are never removed, so the booking's own frozen provider id stands for "the saved
  document lists `default`" in the worker.
- **A lapsed combined grant** re-approved through `connections.link` for `calendar` gives a grant for `calendar` alone;
  Meets work again, and the spreadsheet's own lapse shows on its own row until it is re-approved.
- **Proof:** `tests/test_sql_format_3_gains.py` (`ConvertedCalendarSQL`, `ConvertedLinkSQL`, `ConvertedMeetSQL`: the
  real worker makes the Meet on the website's calendar with the stored grant, single and combined, no new approval) and
  `tests/test_format_3_gains.py` (`ConvertedCalendar`).

## Birth details stay out of the Google Sheets (Q23, D-104)

The Google Sheets copies of a format 3 booking (the client's and the team's) keep every column, layout and header, but the three cells `Birth date`, `Birth time` and `Birth place` are empty; birth details stay only in the booking system (and the visitor's notes stay in the Sheets as before):

- **Python:** `google_records.sheet_values` (layouts 3 and 4; layout 4's payload hash is taken over the blanked row) and `sheet_projection.values_for` blank them for a booking that is format 3 by the same rule as the Meet dispatch (`booking_format.format_3`). Layouts 1 and 2 have no birth cells; version 1 and 2 rows are byte-identical.
- **The database checks it too** (047): `entry_assign_sheet_row` refuses (NULL) a layout 3 or 4 row of a format 3 booking whose birth cells are not empty, and `approve_sheet_projection` answers `invalid` for such a booking row. Format 3 is recognised from the snapshot or the booking's saved policy, as 046 does. Everything else in both bodies is unchanged.

## Tests

Chats and audio calls: `tests/test_provider_talk.py` (what Google is told), `tests/test_sql_calendar_copies.py` (the queueing, the look back, the finish) and `TalkDispatchSQL` in `tests/test_sql_meet_v3_dispatch.py` (the whole way with the real worker). `tests/test_setup_connect_google.py` and `tests/test_sql_connect_google.py` (the command, its reading of the hosting's value, its row, and the way from a new person to her approval link). `tests/test_sql_meet_v3.py` (the map, the job sources, the finish guard per state and job kind, the status, in-person copies, grants, and a byte-for-byte check of every copied body), `tests/test_provider_meeting.py`, `tests/test_meet_owner_page.py`, `tests/test_google_job_boundaries.py` (`FormatThreeMeetDispatch`), `tests/test_in_person_calendar.py` (its 20 earlier tests unchanged), `tests/test_settings_v3.py`, `tests/test_sql_settings_v3_save.py` and `tests/test_snapshot_readers_v3.py`. Connecting a person: `tests/test_sql_connect_person.py` and `tests/test_setup_connect_person.py`, both on `tests/fixtures/ways-to-talk/connect-person.json`. Build notes and runs: the team's evidence records (outside this package). **Part B's tests are owed** (the first installation's decision D-110: no tests are written or run until its Stage 5): the readiness read, the writers' refresh, the expiry through the worker's plan, the races, the Sheets rule in SQL and Python and the grants are listed in the team's tests-owed register (outside this package); Part B was checked by one recorded walk-through and a fresh-eyes review, recorded there. Everything runs against test doubles: no Google Cloud project, account or real call is used before chunk 22.

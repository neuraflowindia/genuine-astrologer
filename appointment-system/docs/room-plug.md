# The room's plug — contract, version 1

Booking system 2.0. Written 2 December 2026 (UTC); brought into line with the code as built, with its security review, and with the decisions of the same day that moved people and their keys wholly to the room (RD-48) and regrouped the catalogue to the room's screens (RD-57; the room map's §9, outside this package). Migrations `061_plug_state.sql`, `062_plug_leases.sql`, `063_plug_catalogue.sql`, `064_remove_website_sign_ins.sql` and part B's `068_plug_catalogue_b.sql`, with the re-makes of `065_format_3_meeting_kinds.sql` (`plug_open`, `plug_providers`, `resource_connection_status`) and `067_format_3_site_catalogue.sql` (the website's switches and reviews in each save's members, §7); chunk 03's `069_read_limit_and_move_numbers.sql` (the public read's size limit, §19; the moved bookings' numbers), `070_staff_own.sql` (a team member's own actions and `plug_open`'s staff rules, §8, §15.4) and `071_frozen_rules.sql` (`asked_by`, and each booking's own change rule, §15.2); chunk 04's `080_reminders_and_message_actions.sql` (the channels' database functions, §15.7) and `081_plug_catalogue_c.sql` (the channels' rows, `lookup` and `ages` in the website's members, the booker and the reminder in the booking detail, a closure's public part and the new Needs a look items; §7, §15, §17), with `/admin` (§22); the engine modules `plug_config.py`, `plug_token.py`, `plug_body.py`, `plug_catalogue.py`, `plug_features.py`, `plug_leases.py`, `plug_database.py`, `plug_routes.py`, `plug_actions.py`, `plug_actions_b.py`, `plug_actions_staff.py`, `plug_actions_messages.py` (chunk 04), `plug_filters.py`, `owner_operations.py` and `resource_consent.py`; the operator tool `tools/plug.py` and its guide `docs/plug-operator.md`. This document says what the room may ask a website and what the website answers. Code, tests and the room are built against it; a change to it is a new contract version (§25).

**Words.**
- *The room* is the one place where people sign in and work; it talks to each website only through *the plug*. People, their keys and their passwords live only in the room (RD-48).
- *The website* is one installation of this booking system.
- `<room origin>` is the room's own address, which a website learns only from its hosting values (§21).
- *The installation id* is the website's public name, not a secret: the website's own browser code and committed settings may carry it. Knowing it opens nothing; only the room's signed request does (§2).
- *The team* are the people with the master role. *A person* is anyone the room signs a request for.
- *The agency copy* is the engine's `agency_sheet` record resource (the team's own record copy).
- *A screen* and *a feature* are the room's own units of permission, the ones its key editor offers (§7).

**Who checks what.** The website never trusts the room's screens. The room's signed request is the website's only evidence of who is acting (RD-48), and the website still checks the token, the role, the provider filter and the features itself, in Python **and** inside the database (`plug_open`), so a mistake in the room cannot widen what a key reaches; the few rules only one layer can check are named in §17. Every permission check the engine's SQL already makes stays where it is.

**What the website never does.**
- It never calls, imports or fetches anything from the room.
- It never names the room and never points to it: no answer of the website carries the room's address (§22).
- It keeps no human password.
- It never returns a token, a lease, a session value, a key-ring value, a Google secret, a database address, or any field the reused engine function does not already return.

---

## 1. The request

- **Address and method:** `POST <website origin>/api/plug/v1/<action>`. Every action is a `POST`, reads included, so the body digest binds every parameter. A request with a query string is refused (`plug_refused`).
- **Headers:**
  - `Authorization: Bearer <token>` (§2);
  - one `Content-Type` header, `application/json`, optionally with `charset=utf-8` (any letter case, quoted or not);
  - no `Content-Encoding` other than `identity`.
  
  The `Host` header is never used for any check.
- **Body:** one JSON object (`{}` when an action takes nothing), UTF-8 with no byte-order mark.
  - The room sends non-ASCII characters raw, not escaped as `\uXXXX`, with compact separators (`ensure_ascii=False`, `separators=(",", ":")`), so a Hindi document costs 3 bytes per character, not 6.
  - The website accepts any valid JSON, escapes included, within the limits below.
  - No duplicate member names, no fractional or exponent numbers (every number is an integer), no `NaN` or `Infinity`, nesting at most 32 deep (the engine's own JSON rules, `serialization.py`).
- **Body limit**, counted on the bytes received: **16,384 bytes** for every action, as every other route of this website; **135,168 bytes** for `fees.save` and `website.save` (the engine's 131,072-byte settings document plus its envelope) and for `messages.ids` (the approved template ids); **1,114,112 bytes** for `messages.pack_load` alone (a message pack of up to 1 MiB plus its envelope, chunk 04, §15.7). A body over the limit is refused before the token is read.
- **Answer:** JSON with `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` and `X-Robots-Tag: noindex, nofollow`.
  - Success is `200`. `202` is used only where the engine itself answers "accepted, not yet effective": `site.booking`.
  - Refusals are exactly `{"code": "<code>"}`, never free text (§19). `please_wait` adds `retry_after` (seconds) and the `Retry-After` header.
- **Redirects:** the room never follows one; the website never answers one on `/api/plug/*`.

## 2. The token

A compact JWS (RFC 7515), at most **12,288 bytes** as sent in the header; a token with every claim at its longest is under a quarter of that. The cap is below the host's own request-header limit.

**Header**, exactly these three members and no others: `{"alg":"ES256","typ":"plug+jwt","kid":"<thumbprint>"}`.
- `kid` is the RFC 7638 SHA-256 thumbprint (base64url, no padding) of one of the website's plug keys (§21, Appendix A).
- Refused (RFC 8725 §3.1, §3.10, §3.11):
  - any `jku`, `jwk`, `x5u`, `x5c`, `x5t`, `crit`, `cty`, `b64` or other member;
  - any other `alg` (`none`, `HS256`, `RS256`, `EdDSA`, …);
  - any other `typ`.
- The signature is checked with PyJWT, `algorithms=["ES256"]`, against the one key whose thumbprint equals `kid`. PyJWT's own time checks are switched off; the website applies the rules below itself.

**Claims.** Every claim below is required unless marked; no other claim is allowed. Every check passes or the whole request is refused with one code, `plug_refused` (§19).

| Claim | The room sets | The website checks |
| --- | --- | --- |
| `iss` | `<room origin>` | equals the hosting value `BOOKING_PLUG_ISSUER` exactly |
| `aud` | `plug:<installation_id>` of one website | a string (never a list) equal to `plug:` + this installation's id |
| `sub` | the person's stable id | a lowercase canonical UUID |
| `rol` | `master`, `client_owner` or `client_staff` | one of the three |
| `prv` | client staff only: their provider id | present exactly when `rol` is `client_staff`; matches `^[a-z0-9][a-z0-9-]{0,79}$` |
| `grt` | client roles only: the features the master gave this key (§7), sorted, no repeats | present exactly when `rol` is a client role; an array (possibly empty) of known feature names, sorted ascending, unique; every change value in it comes with its see value (§7) |
| `sid` | the room session's id (an HMAC digest the room makes) | 64 lowercase hex characters; not signed out at this website (§9.6). The website keeps only its digest, `sid_digest = hex(SHA-256("plug-sid:" ‖ sid))`, never `sid` itself |
| `sst` | the room session's start (NumericDate), the same in every token of that session | an integer; `0 < sst ≤ iat`; for a request on an existing lease, and for any later lease of that room session at this website, equal to the lease's own `sst` (§9.2) |
| `sxp` | the room session's absolute end (NumericDate) | an integer; `now < sxp`; `0 < sxp − sst ≤ 28,800`; for a request on an existing lease, equal to the lease's own `sxp` |
| `iat` | now (NumericDate) | an integer; `iat ≤ now + 5` |
| `exp` | `iat + 60` at most | an integer; `now < exp`; `0 < exp − iat ≤ 60` |
| `jti` | 128 random bits, base64url (22 characters) | matches `^[A-Za-z0-9_-]{22}$`; never seen before at this website (§5) |
| `htm` | `POST` | equals `POST` |
| `htu` | `<website origin>/api/plug/v1/<action>` | equals the **configured** installation origin + the request path, exactly |
| `bdh` | base64url (no padding) of SHA-256 of the exact body bytes | equals the digest of the bytes received |
| `axn` | the action's name | equals the action in the path, and the action is in this website's catalogue (§15) |
| `auth_time` | when the person last signed in at the room (NumericDate) | an integer, `0 ≤ auth_time ≤ now + 5`; **recorded only** |
| `amr` (optional) | how the person signed in at the room | an array of at most 5 short strings (1–32 printable ASCII characters); **recorded only** |
| `ver` | `1` | equals the integer `1` |

Validation follows RFC 8725: one algorithm, one key per `kid`, explicit `typ`, a required audience, no list audiences, no claim ignored.

## 3. The private claim names

`axn` (the action) is a private name chosen not to collide with registered claims: `act` (RFC 8693) means another thing and is never used. `prv`, `grt`, `sid`, `sst`, `sxp`, `bdh`, `htm`, `htu` and `ver` are private to this contract; `htm` and `htu` borrow their meaning from RFC 9449 without using DPoP.

## 4. Order of checks

Each step runs only when the one before it passed. Everything before step 7 happens without touching the database, so a refused request wakes no database (proved by a statement counter in the tests).

1. **Is the plug configured?** If `BOOKING_PLUG_KEYS` or `BOOKING_PLUG_ISSUER` is absent, empty or unusable, every `/api/plug/*` request is passed to this application as a request for `/api/plug-unknown`, before the body is read. The answer is therefore exactly the application's own answer for an address it does not have, whatever the request's shape.
2. **The failure limiter.** It only decides how a request that fails a later step is answered (§5).
3. **The request shape:** method, no query string, content type and encoding, body size (§1).
4. **The token:** size, three parts, header, signature (§2).
5. **Every claim** (§2), then the body: valid JSON under the rules of §1, and its digest equals `bdh`.
6. **Role, features and body allow the action** (Python):
   - the action is in the catalogue for this role (§15);
   - the key's effective features include one the action needs (§7);
   - the body has exactly the members the action takes (or, for a merged action, exactly one of its forms), of the right types (otherwise `plug_refused`); a save carries one part, a document or one person's profile, and the revision it names;
   - it names nothing outside the role (otherwise `not_allowed`): a client action naming `agency_sheet` or the record role `agency`; a staff closure for anything but the staff member's own provider (`*` included); a client owner's connection link for anything but a provider's calendar (§9.6 rule 3 of the room map).
7. **The database, through the company login.** `plug_open` (§9.2) checks, in the same rules as Python where both apply: shut? a signed-out room session, or one begun at or before the last restore or shut? single use; limits; a staff member's provider; role, features and the named resource; a client owner's connection link; each save's revision and its own members (§7); the settings format. It also uses or opens the lease, and writes the lease's times onto the lease's own session row. Every request that reaches the database also reports the website's configured room-key thumbprints (public), which a shut and a reopen use (§22).
8. **The action** (§15), in its own transaction, through the company login (owner scope) or the provider login (provider scope).
9. **`plug_record`**: the action's outcome is added to the request's record.

## 5. Single use and limits

- **Single use:** the digest `sha256("plug-jti:" ‖ aud ‖ ":" ‖ jti)` (hex) is the primary key of `plug_requests`, inserted in the transaction in which `plug_open` checks the request. A second request with the same `jti` is refused (`plug_refused`), whatever else it carries. A retry always carries a new `jti` (and the same `operation_id`, §16).
- **The failure limiter** counts refusals (`401` and `403`) per running function instance. After 30 within 60 seconds, a further refusal of a request **whose signature was not verified** answers `429 please_wait` instead of its own code. A correctly signed request is never refused by it.
- **Limits per website,** kept in `plug_state` and changed only by `tools/plug.py limits` (no release needed): **120 reads a minute, 12 writes a minute, 600 requests an hour**, counted in `plug_open` from `plug_requests`.
  - Each limit holds for the website as a whole.
  - Client roles together may use at most the limit minus a quarter of it (rounded down), which stays reserved for the master.
  - One client person may use at most half of the limit (rounded up, at least one).
  - Over a limit: `429 please_wait` with `retry_after`, the time until enough counted requests leave the window. Requests refused by a limit are not counted again.
  - Once 60 requests have been refused by a limit within the last minute, further requests refused by a limit are not recorded, and their `jti` is not spent, because the request never ran.
  - `plug.sign_out` is recorded but never limited.
  - The numbers are to be measured against the room's screens and tuned.

## 6. Roles and the engine's own scope

| Room role | Engine scope | The lease's session row | Sees |
| --- | --- | --- | --- |
| `master` | owner | a company session of the website's team identity, `plug-team` | everything on the website |
| `client_owner` | owner | a company session of the website's client identity, `plug-client` | everything on the website its features show (§7), never the agency copy or the master's settings members (§17) |
| `client_staff` | provider, with `prv` | a provider session for `prv`, method `plug` | only rows of its own provider (the engine's `staff_sees`, 060): another provider's booking answers as missing |

**Two company identities.** Each website has two company identities, made by `plug_provision_identities` (062; `tools/setup.py enroll-company` on a new installation). Both are enabled, with the audience `installation:<installation_id>`, both capabilities, and the installation's own team address, as the engine requires. The engine therefore records the team's work and the client owner's work under different actors, in the website's own database only (RD-49: no answer says who changed something).

**The staff invariant.** A `client_staff` request never opens or uses an owner-scope (company) session, and never calls an engine function through one. Its actions run through the provider login, with its provider session. Only the plug's own functions run through the company login for it: `plug_open`, `plug_record`, `plug_sign_out`, `plug_end_lease` and `plug_hello_facts`. None of them gives an owner-scope session to anyone. This is tested for every action with the Python checks bypassed.

## 7. Features: the room's key editor

The room's key editor gives each client key seven rows of Off / See / Change (RD-56). The website speaks exactly that vocabulary: **twelve features** (room map §9.1, RD-57). The master holds everything and carries no `grt`.

| Row in the room | See | Change |
| --- | --- | --- |
| Bookings and time off | `bookings.see` | `bookings.change` |
| Hours | `hours.see` | `hours.change` |
| Services and fees | `fees.see` | `fees.change` |
| Inquiries | `inquiries.see` | `inquiries.answer` |
| Payments | `payments.see` | – |
| Booking on and off | – | `booking.change` |
| Website | `website.see` | `website.change` |

**Pairing.** A change value counts only together with its see value (`bookings.change` → `bookings.see`, `hours.change` → `hours.see`, `fees.change` → `fees.see`, `inquiries.answer` → `inquiries.see`, `website.change` → `website.see`), exactly as the key editor dims a change whose row is off. `booking.change` stands alone (the booking state is always shown) and `payments.see` has no change value. A token whose `grt` holds a change value without its see value is refused (`plug_refused`), and both layers compute the same *effective features* (`plug_catalogue.effective`, `plug_effective` in 062).

**Roles first (CR-M1).** A row's master-only status lives in its roles: both layers check features only for a client role on a row that names some. So every row only the master may use has the roles `master` alone, and every row a client role reaches names at least one feature, except `plug.hello`, `plug.sign_out` and part B's `site.state`. A test reads `plug_actions` and `plug_catalogue.CATALOGUE`, proves both rules for each and proves the two equal; the table itself refuses a row that breaks them.

**What client keys never reach.** Cancelling before the time and the payments To do (but where the website lets its owner work the refunds, below), connections, adding people or services, the agency copy and keys stay the master's (RD-56); so do sellers' details, payment notes, cancellation rules, message wording and limits, the time zone, the meeting kind, languages and the email budget.

**Who works the refunds (`owner_refunds`, 2.0.0-rc.7, 094).** A website whose settings hold `"owner_refunds": true` lets the person who takes the bookings send the refunds herself: a key of the role `client_owner` whose effective features hold `payments.see` then *works the refunds*. It reads the refunds to make and the payment cases (`site.state`, `payments.list`) and the whole meaning of a cancellation (§15.2), closes them (`payments.done`), and, with `bookings.change`, cancels before the start. Left out or `false`, and for every other key (a team member's always), everything is as before. One rule in the database decides it (`plug_refunds`), when a request is opened (`plug_open` answers `refunds: true`, which Python goes by) and again, through the lease (`staff_scope`), in the functions that show the entries, tell what a cancellation means, cancel, and close a refund (the three that close a payment case are reached only through a request that was opened), so a change of the setting counts from the next request. It is no feature of a key and no row of the editor; `plug.hello` names `owner_refunds` in `features` while it is on. The setting is the master's (`website.save`), and a client's reads never show it. What stays the master's either way: the approvals, record copies, payment accounts, connections and figures of `site.state`, `site.retry` of a `payment:` item, cancelling more than 30 days after the start, and naming anyone but the customer or the person booked as who asked.

**Each save changes only its own members (room map §9.3, CR-M3).** Every member of the format 3 document and of a person's profile belongs to exactly one save, and a client key needs that member's feature, or may not change it at all. A changed member that belongs to another save answers `not_allowed` **for every role**, the master's included, so each button is one write and its Undo is exact.

| Member | Save | Client feature |
| --- | --- | --- |
| each service's `enabled`, `duration_minutes`, `pricing`, and `fees` (a fee of its own for a way to talk, 090) | `fees.save` | `fees.change` |
| each person's `shown` | `fees.save` | `fees.change` |
| services added or removed; a service's `names`, `provider_id`, `required_preparation`, `meetings` and `location`; the services' order | `fees.save` | master only |
| people added or removed (a new person's whole entry); a person's `names`, `status`, `booking`; the people's order | `fees.save` | master only |
| `site.online_payment`, `site.offers`, `site.enquiry`, `site.booking_for_someone_else`, `site.birth_details` | `website.save` | `website.change` |
| `booking_verification`, `required_contacts` (the mobile or email check) | `website.save` | `website.change` |
| `messages.channels` (WhatsApp, SMS, email on or off) | `website.save` | `website.change` |
| `slot_step_minutes`, `notice_minutes`, `horizon_days`, `buffer_before_minutes`, `buffer_after_minutes`, `location` | `website.save` | `website.change` |
| `lookup` (how a visitor finds a booking: name and mobile, or a one-time code), `ages` (whether the age is asked, and the age a visitor books alone from) (chunk 04, 081) | `website.save` | `website.change` |
| `contact_rule` (how an audio call reaches the customer), `email_required`, `notice_bands` (the second notice, for hours of the night), `self_cancel` (customers cancel by themselves) (090) | `website.save` | `website.change` |
| a person's `timing` (its own `notice_bands` included, 090), `payment` (its `direct` and `account` included, chunk 04; its `online_only`, 090), `seller`, `cancellation` (the rule `refund_then_move` included, 090), `message_language` | `website.save` | master only |
| `messages` members other than `channels` (the grid's `booking_reminder` and `reminder_hours_before` included, chunk 04; its `booking_cancelled`, 090); `timezone`, `meeting`, `languages`, `email_budget`, `provider_word`, `offer_word`, `display_duration`, `appointment_changes`, `offers`; `owner_refunds` (094) | `website.save` | master only |
| a person's `self_service` | – | ignored (accepted when present, never compared) |
| `version` | – | no save may change it |
| **anything else**, and any shape the comparison cannot read (the engine then refuses it) | `website.save` | master only |
| a person's profile: `hours`, `contact_hours` | `hours.save` | `hours.change` |
| a person's profile: `contact` (lines shown on the website), `answering_phone` | `website.save` (profile part) | `website.change` |
| a person's profile: anything else | `website.save` (profile part) | master only |

- The comparison runs only when the save names the saved revision (otherwise `409 company_state_changed`, §19).
- `fees.save` and `website.save`'s settings part send the document as shown; a client's document is merged as §15.2 describes, with `required_contacts` written as the engine writes it. `hours.save` and `website.save`'s profile part send one person's profile at its revision.
- **A service's ways and their fees (090).** A client is shown a service's `meetings` only beside its `fees`, to know which ways a fee can be for; whatever a client sends in `meetings` is ignored, never compared and never saved. Once a service has no `fees`, its `meetings` are not shown either.
- **A way without words is refused (090).** A save that newly offers a way (a chat; an audio call that `contact_rule` now allows on WhatsApp; any other) for which the website's current message pack has no line answers `422 way_words_missing`, for every role, and saves nothing (§19). A website that lacked the line before may still save everything else.
- **Profile members left out stay as saved (plug feature `filled_profile`).** Each of a profile's four members (`hours`, `contact_hours`, `contact`, `answering_phone`) that the body leaves out is taken from the saved profile before the comparison, so it is no change; a member that is sent, `null` included, is compared as sent. The contact lines have been kept this way since chunk 03 (070); the hours since the room's session 06 (083, RD-121), so the Website screen sends a person's `contact` and `answering_phone` alone, and a key with `website.change` but no Hours saves them without reading her hours. A first profile (none saved yet) is compared with nothing and is the master's `website.save`, sent whole. Both layers fill the same way (`plug_features.filled_profile`, `plug_profile_filled` in 083; the vectors' `filled` part). `plug.hello` names `filled_profile` in its `features` (§15.2); a website whose `features` lack it is an older build that keeps only the contact lines, so the room sends the whole profile there. A team member's own `hours.save` still sends `hours` and `contact_hours` (070's save checks her profile whole).
- It runs twice, with the same table and the same test vectors (`tests/fixtures/plug/sections.json`):
  - in Python (`plug_features.py`), after the lease opens, reading the saved document through the lease;
  - inside `plug_open` (`plug_settings_sections`, `plug_profile_sections` and `plug_changes_allowed`, 062), against the saved document in the same database, with no Python check in front of it (a test per save proves it).
- The website's own switches (`site_catalogue`) and reviews (`reviews`), since 067: each switch's `on` and each review's `shown` with `website.change`; entries added, removed, reworded or reordered, and anything else about them, the master's. A `website.see` key reads both whole. Detail: `format-3-site-catalogue.md` section 4.

## 8. What each role may do in this chunk

- **`client_staff`:** `plug.hello`, `plug.sign_out`; with `bookings.see` the bookings reads (`bookings.range`, `bookings.detail`, and `bookings.find` by booking number, by reference, or by name, mobile or email) on its own provider's bookings; with `bookings.change` `bookings.move`, `bookings.cancel` (the engine's own rules on when, RD-50; never with `asked_by`), `bookings.correct_contact` on its own provider's bookings, its own provider's time off (`bookings.close_time`, never `*` and never another provider, public only as its own leave, `away`; `bookings.open_time`) and `connections.link` for its own provider's calendar while that calendar's connection needs approving again; with `hours.see` and `hours.change` its own provider's hours (`hours.read`, `hours.save`: `hours` and `contact_hours` only); part B's `site.state` (its own provider only), and with `bookings.change` `bookings.free_times` and `site.retry` for its own provider's `delivery:` and `message:` items (§15.3). Each of these runs in the provider session's own scope (§15.4) and is checked in both layers. A key whose person is archived or not yet live is refused every write. Never: the website's settings, any person's contact lines, payments, inquiries, connections other than its own calendar's link, `connections.finish`, or anything about another provider; another provider's booking, reference, number, profile or calendar answers exactly as a missing one.
- **`client_owner`:** every owner-scope action its effective features allow. Never `connections.finish`, anything about the agency copy, or a connection link other than its one person's stopped calendar (§15.2); `payments.done`, and cancelling before the start, only where it works the refunds (`owner_refunds`, §7).
- **`master`:** everything in the catalogue. Only the master may name anyone at all as the one who asked for a cancellation or a move (`asked_by`, §15.2); a client's key may name only its customer (`visitor`) or the person booked (`provider`), for a move (088) and, where it works the refunds (§7), for a cancellation (094). It is stored, and answered to nobody but the master and a key that works the refunds, only for a booking under the rule `refund_then_move`: who asked for its cancellation, and the customer's late move that ended the refund (`ended_by`) (RD-49, RD-204). People and keys are never added or removed through the plug: they live only in the room (RD-48).

## 9. Leases

A lease lets one room session (`sid`) of one person act at one website in one role. It exists because the engine's own functions authorise through a session row, and because the Google approval needs the issuing session alive and fresh until Google answers.

### 9.1 Making the session row

- **The lease token** is `lease_token = ring.digest("plug-lease", sub ‖ ":" ‖ sid_digest ‖ ":" ‖ rol ‖ ":" ‖ (prv or ""))`.
  - It is made with the website's own key ring: the company-session ring in owner scope, the provider-session ring in provider scope.
  - It never leaves the website and is never stored. The website can make it again from the lease's own row, which keeps `sid_digest`.
- **Owner scope:** a `control_company_sessions` row for the role's company identity (§6).
  - `token_hash = ring.digest("session", lease_token)` and `csrf_hash = sha256(ring.digest("csrf", lease_token))`. These are exactly the digests the engine's company routes made, so every engine function that takes a company session runs unchanged.
  - `credential_revision` is `1`, never null (Google attempts record it).
- **Provider scope:** a `provider_sessions` row for `prv`, method `plug`, made the same way with the provider-session ring.
- **The session row carries the lease's own times,** and its `created_at < fresh_until` rule is kept:
  - `created_at` is the room session's start `sst`;
  - `expires_at` is the lease's end;
  - `fresh_until` and `last_used_at` are written by `plug_open` on every request, in the same statement as the lease (§9.2), so the engine's own freshness and idle checks read the same times as the plug.
- **Successive leases of one room session share one session digest** (the lease token does not change while the ring keeps its active key). A new lease rewrites the existing session row with its own times. When a lease ends, its session row is ended in the same transaction (`revoked_at` now, reason `lease_ended`), and so are every Google link and attempt it issued (§15.2).
- **A key-ring change.** When the ring's active key changes, the lease token changes too. `plug_open` compares the digest the request brings with the lease's own; on a mismatch it ends the old lease (`ring_changed`) and opens a new one.

### 9.2 Opening and using (`plug_open`, one transaction)

`plug_open` first notes the website's room-key thumbprints. For any action that uses a lease, it then takes a transaction advisory lock on (`sid_digest`, `sub`, `rol`, `prv`), so several first requests sent at once open one lease and the others use it. It records the request (single use, §5) and checks, in this order:
1. the plug is not shut;
2. the `sid` is not signed out, and the room session began after the last restore and after the last shut (`sst` later than `plug_state.restored_at` and `sessions_after`); otherwise `sign_in_required`;
3. the `jti` is not a replay;
4. the room session's start is not in the future;
5. the limits;
6. a staff member's provider is in the saved settings and not archived;
7. the role, the effective features and the named resource (the agency copy; a staff closure of another provider; a client owner's connection link, which needs a website with exactly one person who is not archived, that person's calendar, and a connection that needs approving again: room map §9.6 rule 3);
8. a save names the saved revision, and changes only its own members, each with a feature the key holds (§7);
9. the settings format (§19).

Then:
- **An action of scope `–`** (`plug.hello`) is answered `{code:'ok', lease_id:null, scope:null, format}` without touching any lease.
- **The lease is alive** — not ended, before its end, used within the last 30 minutes, with the token's `sst` and `sxp` equal to its own (otherwise `plug_refused`). It is marked used now, on the lease and on its session row, and made fresh (§9.3). If the lease's session row was ended some other way, the lease ends with it (`engine_refused`) and a new one is opened.
- **The lease is missing** (never made, or ended). `plug_open` creates the lease and its session row (§9.1):
  - a room session that had a lease here before must carry that lease's `sst` (one start per room session, CR-S1; otherwise `plug_refused`), so the website itself holds every room session to eight hours from one start;
  - the lease ends at the earlier of the token's `sxp` and eight hours after `sst` (with `sxp − sst ≤ 28,800`, that is `sxp`); a room session already past that end gets `sign_in_required`;
  - the lease is fresh (§9.3).

`plug_open` answers `{code:'ok', lease_id, scope, format}`. **Every action except `plug.hello` and `plug.sign_out` needs a lease.**

Without a website-checked proof, the one-start rule guards against a mistake in the room, not a stolen signing key; a shut and a key rotation do that (§22, §24).

### 9.3 Freshness

The engine asks for a *fresh* session (one used for a person's action within the last ten minutes) for writes that cannot easily be undone. **Every request `plug_open` accepts on a lease sets `fresh_until` to the earlier of now + 600 seconds and the lease's end**, on the lease and on its session row (P-2).

Said plainly: freshness is now kept only so that the engine's own checks pass. It is no longer a security property, and the website no longer derives it from a time it verified itself (RD-45's rule is void under RD-48). The room's signed request is the website's only evidence that a signed-in person is acting, and a separate "confirm it's you" step is ruled out (the room asks nobody to confirm what they just did). The website's per-request evidence is the 60-second, single-use token bound to the method, the address and the body (§2, §5).

`auth_time` and `amr` are recorded, never trusted.

### 9.4 How the engine accepts a lease

`062` re-makes two engine functions, each from its running definition with only this change:
- `control_authorize` accepts a company session only when the plug is not shut and the session's lease is alive. There is no password-credential join any more. Every other condition stays: identity enabled, restore generation, capability, CSRF, and freshness and idle read from the session row, which carries the lease's times.
- `provider_session_check` accepts a provider session only when the plug is not shut, its lease is alive, and its provider is in the saved settings and not archived. There is no provider-account join any more.

### 9.5 When a lease ends

A lease ends:
- after 30 minutes unused;
- at its end (at most eight hours after its room session began);
- when the plug is shut;
- at a restore (§22);
- when the ring changes (§9.1);
- when the engine refuses its session (`lease_ended`, §19);
- at `plug.sign_out`.

Each end is written on the lease and on its session row at once, and every Google link and attempt the lease issued stops working with it (§15.2). An ended lease is never revived.

**The room ends a key's sessions (P-2b).** With people and keys only in the room, the room's own controls replace the plug's old key and person removal: when the master turns a key off, gives it a new password or ends its sessions, the room sends `plug.sign_out` for each of that key's live room sessions to every website it opened, which ends their leases and the Google links they issued at once.

**Every shut**, by the operator tool (§23):
- ends every lease;
- refuses from then on every room session that began at or before the shut;
- makes a rotation of the room's signing keys due. The plug cannot be reopened until the redeployed website reports plug keys sharing none of those it held at the shut (§22).

### 9.6 Signing out

`plug.sign_out` accepts any valid token for that room session (RD-48: the signed request is the evidence). It never creates a lease.

It always writes the sign-out mark for the session (`plug_sign_outs`, which keeps `sid_digest`), ends every lease of that session at this website, and answers `{"code":"signed_out"}`, also when nothing was open. Signing out is final for that session: it never opens a lease here again (`sign_in_required`).

A restore can bring back an older state without a sign-out mark. That is why every room session that began at or before the restore is refused from then on (§22).

### 9.7 Old rows

Leases, their session rows, sign-out marks and plug requests are removed by the website's existing daily removal pass 366 days after they end (§20). Nothing is removed after 30 days, and the plug adds no clean-up, timer or schedule of its own.

## 10–14. (Removed)

What these sections held, the website's own check of a person's device, the sign-in proof, the per-request touch, the website's register of people and keys, and the policy table, was removed by RD-48 (2 December 2026). The website keeps no person, key or proof; §2, §9 and §24 say what replaces them.

## 15. The catalogue

### 15.1 Conventions

- **Bodies** are the members listed per action, and nothing else; a merged action takes exactly one of its listed forms.
  - A missing, extra or wrongly typed member, or a body fitting no form or two, is a body failure (`401 plug_refused`).
  - A value the engine's own route rules refuse (a reason too long, a closure over 31 days, a time with seconds) answers `422 invalid_request`.
- **Formats:** UUIDs are lowercase canonical strings; times are RFC 3339 with an offset; dates are `YYYY-MM-DD`.
  - Revisions that can exceed 2^53 are decimal strings (`^[1-9][0-9]{0,18}$`), as in the engine's own routes: the `revision` of the booking switch and of every save.
  - The `expected_revision` of a booking or a payment item is an integer.
- **`operation_id`:** every write carries the room's UUID (never the nil UUID). A retry uses a **new** `jti` and the **same** `operation_id`; the engine answers a repeated operation with the same result.
- **Reasons:** where the engine needs a reason, the room sends a standard reason naming the action (for example "Booking switched off from the room", "Closed from the room"), so nobody has to type one (RD-55).
  - Lengths: closures, moves, cancels, corrections and payment items 2–500 characters; the booking switch and connection links 5–300; saves 0–300 (the engine decides when one is needed).
  - A reason is the team's own record; it never reaches the visitor's message or any screen (RD-49).
- **Calendar ranges** follow the engine's rules (060, 063):
  - a range covers at most 31 days (`to − from ≤ 30`), starting no earlier than 31 days ago and ending at most 366 days ahead;
  - a month is named by a date in it, from two months back to thirteen months ahead.
- **Closures** follow the engine's rules (044, as lane D's 063 changes them for RD-50): at most 31 days long, ending at most 366 days ahead; a closure for `*` answers one claim per provider, each opened again on its own.
- **Answers** are the reused engine function's answer, passed through as it is, minus any session or CSRF value, and with §17's filters. An engine answer that is a list is wrapped in an object. Otherwise the answer is a refusal of §19; engine refusal codes keep their meaning (date and input refusals `422`, conflicts `409`).
- **Owner scope calls the 060 functions directly,** with the support marker (`<website origin>/company/booking-support` and the Google client id), so every booking is reachable, paid or not (RD-21). Payment items are passed to the engine as `payment:` ‖ `case_id`.
- **Columns** in the tables below:
  - *Kind*: read or write.
  - *Scope*: `–` (no lease), `owner`, or `any` (owner for master and client owner, provider for client staff).
  - *Roles*: all = master, client owner, client staff; owners = master, client owner.
  - *Features*: a client key needs one of these (`–`: none).
  - *Old format*: the action also works while the saved settings are format 1 or 2 (otherwise `409 settings_format_old`).

### 15.2 The actions lane P builds (room map §9.2)

Twenty of the room map's twenty-six actions; the other six are part B's (§15.3).

| Action | Body | What it does | Kind | Scope | Roles | Features | Old format |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `plug.hello` | `{}` | Answers `installation_id`, `release`, `settings_format` (1, 2 or 3), `provider_word` (format 3 only), `booking` (the public booking state: `enabled`), `actions` (the names this website supports, sorted), `features` (what this website's release can do beyond its actions, sorted: `filled_profile`, §7; since 2.0.0-rc.3 also `meeting_chat`, `contact_rule`, `email_required`, `notice_bands`, `full_day`, `fee_per_way`, `online_only`, `refund_then_move`, `self_cancel` and `cancelled_row`, and since 2.0.0-rc.5 `payment_kept` (§15.2, §15.3), each the setting or behaviour of its name: it says the release has it, not that this website uses it; a room offers a control only for a name it finds here. One name is different: since 2.0.0-rc.7 `owner_refunds` (§7) is there only while this website's setting is on) and `contract` (`1`). Opens no lease. | read | – | all | – | yes |
| `plug.sign_out` | `{}` | §9.6 | write | – | all | – | yes |
| `site.booking` | `{"operation_id", "generation", "revision", "enabled", "reason"}` | The booking switch in the website's head: `control_command`, then the publisher and the worker ring, as the old company route did; `200` when effective, `202` when pending | write | owner | owners | `booking.change` | no |
| `bookings.range` | one of `{"from", "to"}`, `{"day", "after"?}`, `{"month"}` | The one read for the list and the calendar: `studio_calendar_range` (a range), `studio_calendar_list` (one day, a page at a time) or `studio_calendar_month` (a month's day counts). Each item (063): `id`, `kind`, `starts_at`, `ends_at`, `name`, `service`, `state`, `did_not_take_place`, `closure_id`, `closure_starts_at`, `closure_ends_at`, `resource_id`, `resource_name`; since 081 (chunk 04) also `booker_name` and `age_years` (who booked for someone else, and the age when the website asks it) and `payment_method` (the way of paying the visitor chose: `online` or `direct`) for a booking, since rc.3 its `contact_channel` (`whatsapp` or `phone`) where it has one, and `closure_public` for a closure (`null`, or its public part as `bookings.close_time` took it); a closure item carries its closure's id and whole range and no reason for anyone; cancelled bookings are listed with their state | read | any | all | `bookings.see` | no |
| `bookings.find` | one of `{"number"}` (8 digits), `{"reference"}` | By booking number: `studio_booking_by_number`, every role in its own scope, its receipt's payment facts only for a key with `payments.see` (as `bookings.detail`). By reference: `studio_booking_lookup`, every role in its own scope (a team member's key only its own provider's bookings, §15.4), its payment observations (`payments`) and its count of open payment cases (`unresolved_payments`) only for a key with `payments.see` (otherwise an empty list and no count; for a team member's key the database itself answers an empty list and no count, §17). A booking moved from a 1.x website keeps its reference, and each of its appointments still to start when it moved got a booking number at the move (step 6 of `move-from-1x.md`); both forms find it, exactly as a booking made here. Its visitor's receipt, emails and lookup do not show that number. Part B adds the search by name, mobile or email (§15.3). | read | any | all | `bookings.see` | no |
| `bookings.detail` | `{"claim_id"}` | `studio_appointment_detail`: no `history` (RD-49); `did_not_take_place`; `can_cancel` (the master: confirmed; a client role: confirmed, started and at most 30 days after the start; a key that works the refunds, §7: confirmed and at most 30 days after the start) and `can_reschedule` (not started, provider not archived); its `receipt` keeps the way of paying (`payment_method`, `amount_due_paise`, `direct_note`), and its payment facts, with no exceptions (`payment_state`, `captured_paise`, `refunded_paise`, `payment_checked_at`, the payment order's `order_state`, `attempted_at`, `provider_order_id`, `resolution` and `resolved_at`, `paid_at`, `payment_reference`), only for a key with `payments.see` (otherwise left out; for a team member's key the database itself leaves them out, 070, §17; security review 03 S-7). Since 081 (chunk 04) also `booker_name`, `relation` (`parent`, `child`, `spouse`, `sibling`, `other_family`, `friend`, `ward` or `null`), `age_years`, `guardian_agreed` (`true` when a parent or guardian agreed for a child), `payment_method` (the visitor's choice, `online` or `direct`) and `reminder`: `null`, or the day-before reminder of the booking's current revision, `{"due_at", "channels": {<channel>: "waiting" | "sent" | "not_sent" | "failed"}}` (`due_at` the start less the website's reminder hours; a channel the owner switched off for the reminder is left out). Since rc.3 `contact_channel` (`whatsapp` or `phone`), only where the booking has one (a chat, or a call under a `contact_rule`; [format-3-booking.md](format-3-booking.md)); and, only for a booking made under the rule `refund_then_move`, `cancellation` (below the table) | read | any | all | `bookings.see` | no |
| `bookings.move` | `{"operation_id", "claim_id", "expected_revision", "starts_at", "reason", "asked_by"?}` | `studio_appointment_reschedule`, only before the start, for every role. Under `legacy_notice` (the booking's own change rule: the one in the settings it was booked under, never the website's current one; 071) a client role keeps the late-change limits (`late_reschedule_used`, `original_time_review_required`, the deadline as `time_unavailable`); the master's moves are free of them (RD-50, RD-60). The answer adds `old_time_closed` (true when the old time fell inside a closure and closed again: the room offers no Undo). `asked_by` (088) says who asked for the new time: from the master one of `visitor`, `client`, `provider`, `support`; from a client's key only `visitor` or `provider` (another word is `403 not_allowed`, in Python and again in the database). It is stored with the move, where it decides what the customer may still do under `refund_then_move`, and no answer to a client's key says it; a retry of the same `operation_id` with a different one answers `409 request_conflict`; left out or `null`, nothing is stored. Under `refund_then_move` a move is always the team's decision: no late-change limit, for any role | write | any | all | `bookings.change` | no |
| `bookings.cancel` | `{"operation_id", "claim_id", "expected_revision", "reason", "asked_by"?}` | `studio_appointment_cancel`: the master any time; a client role only at or after the start ("Didn't take place"; before it the engine answers `409 cancel_not_started`), but a key that works the refunds (§7) before it too, and at most 30 days after it (later `409 cancel_too_late`; the master has no limit; security review L1). A cancellation at or after the start sends nothing to the visitor or the business on any channel (no email, no calendar update, no WhatsApp or SMS); the record copies follow. A booking paid online with an accepted payment and no full refund opens a refund item (part B's `payments.list`). `asked_by` says who asked for the cancellation: from the master one of `visitor`, `client`, `provider`, `support`; from a key that works the refunds only `visitor` or `provider`, and before the start it must be there (without it `422 invalid_change`), because it decides whether the fee goes back. It is stored with the cancel's own record; no email, message or record copy carries it, and no answer but the `cancellation` below (RD-49). Any other client's key that sends it, or one that names somebody it may not, is refused (`403 not_allowed`), in Python and again in the database; an unknown value answers `422 invalid_request`; a retry of the same `operation_id` with a different `asked_by` answers `409 request_conflict`. Without it, nothing is stored and nothing is derived. A "Didn't take place" carries none unless the master gives one. The answer adds `did_not_take_place` (RD-50, RD-59, RD-60); since 088, for the master and since 094 for a key that works the refunds, `verdict` and `refund_paise` (a booking under `refund_then_move`, below the table) and `email`: whether the customer gets the cancellation email (with a verdict, or when the website has its own `booking_cancelled` row in `messages.grid`). A repeat answers what was stored the first time | write | any | all | `bookings.change` | no |
| `bookings.correct_contact` | `{"operation_id", "reference", "expected_revision", "reason", "verification_confirmed": true, "verified_payment_id"?, "email"?, "phone"?}` | `studio_support_change` with the action `contact_correction`, under the support area's own rules (`contact_correction.py`); `verified_payment_id` (`pay_…`) is needed for a booking paid online. Since rc.3 also `422 invalid_details` (the website asks an email of everyone, `email_required`, and the correction would leave the booking without one) and `422 contact_unavailable` (the booking's own `contact_rule` cannot reach the new number). A team member's key: its own provider's bookings only (§15.4). | write | any | all | `bookings.change` | no |
| `bookings.close_time` | `{"operation_id", "resource_id", "starts_at", "ends_at", "reason", "public"?}` | `studio_calendar_close_resource` (063; 081 adds `public`). `resource_id` is a provider id, or `*` for every provider not archived; client staff name only their own provider, in both layers. `public` (chunk 04, B6) shows the closure on the website: `{"kind": "away"}` for one person (her leave, dates only) or `{"kind": "closed", "names": {<language>: 1–80 characters}}` for `*` (the website's closed day, named in every language of the document, checked like a person's direct note: no `@`, link or run of digits); absent, the closure stays private. The reason is never shown on the website. Client staff send only `away`, in both layers. A repeated operation must send the same `public` (else `409 request_conflict`); a public closure that would make the public read too large answers `422 read_too_large` and saves nothing; a public closure, and reopening one, puts the website's read up to date at once. Every free part of the range closes for each provider named; a booked or already closed part stays as it is (never `time_already_reserved`). The answer adds `booked`: the bookings inside the range that have not started, holds awaiting payment included, `{booking_id, claim_id, reference, provider_id, starts_at, ends_at, name, mobile, state}` (client staff: their own); a repeated operation computes it afresh. Time a booking later leaves inside the closure closes again (RD-50). | write | any | all | `bookings.change` | no |
| `bookings.open_time` | `{"operation_id", "claim_id", "reason"}` | `studio_calendar_reopen` (063): any claim of a closure reopens the whole closure for that claim's provider; for client staff only a closure of their own provider | write | any | all | `bookings.change` | no |
| `hours.read` | `{}` | Each person of the saved document (`plug_providers`, 063): `id`, `names`, `status`, and their profile's `revision`, `hours` and `contact_hours` (`company_provider_profile`), null while no profile is saved. A team member's key: its own person only (§15.4). | read | any | all | `hours.see` | no |
| `hours.save` | `{"operation_id", "provider", "revision", "profile", "reason"}` | `save_provider_profile` with one person's profile at its revision; only `hours` and `contact_hours` may change (§7). `contact` and `answering_phone` may be left out: each one left out is kept as saved, in Python and again in the database under the save's own lock; one that is sent must equal the saved value (otherwise `403 not_allowed`). So a key that cannot read a person's contact lines can still save that person's hours. An owner-scope save may also leave out `hours` or `contact_hours`, kept as saved the same way (083, `filled_profile`, §7). A team member's key: its own person only (§15.4). Refused with `422 read_too_large` when the website's public read would pass its limit (§19). | write | any | all | `hours.change` | no |
| `fees.read` | `{}` | `plug_settings` (063): the whole document for the master; for a client role only the members the Services and fees screen draws (each person's `shown`; each service's `enabled`, `duration_minutes`, `pricing`, `fees`, and beside `fees` its `meetings`) with the labels every screen uses (`version`, `timezone`, `languages`, `provider_word`, `offer_word`, `meeting`, and each person's and service's `id`, `names`, `status`, `provider_id`) | read | owner | owners | `fees.see` | no |
| `fees.save` | `{"operation_id", "revision", "settings", "reason"}` (body limit 135,168 bytes) | The format 3 reader, then `company_save_settings`, with members checked by §7. The master sends the whole document; a client role sends the document it was shown, changed: every member it may not be shown is taken from the saved document, and people and services are matched by `id` in the order sent (leaving one out removes it and an unknown `id` adds one — changes only the master may make). A service sent with `"fees": null` has no fees of its own any more, whoever saves; a client that leaves `fees` out keeps the saved ones (090; the same in every `fees.save` and `website.save`). `revision` must be the saved revision (otherwise `409 company_state_changed`). Refused with `422 read_too_large` when the website's public read would pass its limit, and with `422 way_words_missing` when the website's messages have no words for a way it newly offers (§19); nothing is saved. | write | owner | owners | `fees.change` | no |
| `payments.done` | `{"operation_id", "kind", "case_id", "expected_revision", "reason"}` | The To do for one payment case (a client owner's key only where it works the refunds, §7, 094; otherwise `403 not_allowed`, in both layers): `kind` `refund` (a refund made, seen in a full-refund observation: `studio_inbox_refund_verified`), `dispute` (`studio_inbox_resource_reviewed`) or, since 093 (plug feature `payment_kept`), `kept`: the money stays, as the business and the customer agreed (`studio_inbox_payment_kept`). `kept` closes the case and does nothing else: no email, no booking confirmed, no time taken. It is refused with `409 payment_not_kept` unless it is true: the website saw that payment taken, some of it is still there (`paid_paise` more than `returned_paise`, §15.3), no refund of it is under way or unclear, and the case is not a dispute's, nor the payment under one that is open or was lost. A payment in another currency than the booking's shows no money and cannot be kept, as it cannot be closed as refunded. The same payment heard again leaves the case closed. A refund afterwards is seen as before: of a second or a late payment, and of the booking's own, it opens a case; of a payment with a wrong amount the kept case stays closed. Part B adds `refund_owed`, the refund to make after a cancellation (§15.3). | write | owner | owners | `payments.see` | no |
| `website.read` | `{}` | `plug_settings` (063) as for `fees.read`, with the Website screen's members for a client (switches, booking rules, location, `messages.channels`, `lookup` and `ages` (081), `contact_rule`, `email_required`, `notice_bands` and `self_cancel` (090), each person's `timing`); each person's `contact` and `answering_phone` with their profile's `revision` (`contacts`); for the master also `connections`: `google` (`resource_connection_status` and `pending_resource_consents`, as the company page named them; null while Google is not set up) and `records` (`plug_sheet_status`). Part B adds each person's payment account (§15.3). | read | owner | owners | `website.see` | no |
| `website.save` | one of `{"operation_id", "revision", "settings", "reason"}` (body limit 135,168 bytes), `{"operation_id", "provider", "revision", "profile", "reason"}` | One part per request: the settings part as `fees.save` describes, or one person's profile part as `hours.save` does; only the Website screen's own members may change (§7). A `contact_rule` that newly allows WhatsApp calls is refused with `422 way_words_missing` while the website's messages have no words for them (§19). The profile part may send `contact` and `answering_phone` alone: the `hours` and `contact_hours` it leaves out are kept as saved (083, plug feature `filled_profile`, §7), so a key with `website.change` and no Hours saves a person's contact lines. Either part is refused with `422 read_too_large` when the website's public read would pass its limit (§19); nothing is saved. | write | owner | owners | `website.change` | no |
| `connections.link` | `{"operation_id", "resource", "reference"?, "reason"}` | A one-time link to the website's approval page: with `reference`, `issue_resource_owner_link` for one booking's repair (`<website origin>/company/google-repair#link=<operation_id>.<secret>`); without it, `issue_resource_connect_link` for any resource the engine declares (`#connect=…`). A client owner reaches only its one person's stopped calendar (room map §9.6 rule 3, RD-61): the body names a calendar (Python, before the database), the website has exactly one person who is not archived and the resource is that person's calendar whose connection needs approving again (`plug_open` from the saved document and the resource's state; the handler again from `plug_providers`); never `client_sheet` or `agency_sheet`. A team member's key: only the form without `reference`, and only for its own provider's calendar while that calendar's connection needs approving again (§15.4). | write | any | all | `bookings.change` | no |
| `connections.finish` | `{"attempt_id"}` | `finish_resource_consent`, for an attempt Google answered but the website could not install at once (below). Part B adds the workbook step for a spreadsheet (§15.3, CR-S10). | write | owner | master | – | no |

**Google approval links.**
- **Their life.** A link lives ten minutes and works once. The engine re-checks that the issuing lease is alive **and fresh** both when the approver opens the link and when Google's answer comes back (`owner_resource_link_context`, `resource_consent_current`). The request that issues the link makes the lease fresh for ten minutes (§9.3), the link's whole life. The approver must open the link and finish Google's screens within those ten minutes. The room shows the link's ten minutes, not a day.
- **Installed at once.** When Google answers in time, the website installs the permission at once, finishing the attempt with the issuing lease's own session (made again from the lease's row, §9.1). Nobody has to come back to the room, and the approval page says the approval was received. `connections.finish` stays for an attempt that was answered but not installed (for example after a passing failure, or when the issuing lease lost its freshness in between); `website.read` lists those under `connections.google.pending`.
- **A late answer.** Signing out, or the issuing lease ending for any reason (§9.5), makes every link that lease issued fail. An answer from Google after the link, the attempt or the issuing session stopped being current is recorded as failed: the attempt is closed as `failed`, the callback answers `303` to the approval page with `#approved=failed` without exchanging Google's code, and the page shows its failure words. The room offers a new link.

**Removed from part A** (room map §9.2): `plug.shut` (the operator tool's `shut` stays for an emergency, §23); the key and people actions (RD-48); `bookings.action_result` (a retry with the same operation replays, §16); `bookings.resolve_time` (the room converts times with the time zone `site.state` gives); `google.workbook` (connecting a spreadsheet prepares it, in `connections.finish`, part B). Merged: `site.booking.status`, `site.incidents`, `bookings.support_status` and `bookings.time_context` into part B's `site.state`; `records.recheck` into part B's `site.retry`.

**What cancelling means under `refund_then_move`** (088; the rule itself: [format-3-booking.md](format-3-booking.md), "Cancelling: `refund_then_move`"). Only a booking made under that rule has it; every other booking's answers are as before.

| Where | The master, and a key that works the refunds (§7, 094) | Any other client's key |
| --- | --- | --- |
| `bookings.detail`, `cancellation` of a confirmed booking | `rule`, `hours`, `full_until`, `free_move`; `if_customer` and `if_provider`, each `{"verdict", "refund_paise"}`: what a cancel now would mean if the customer asked for it, or the person booked; and `ended_by`, below | `rule`, `hours`, `full_until`, `free_move` |
| `bookings.detail`, `cancellation` of a cancelled booking | the four, and `verdict`, `refund_paise`, `asked_by` as the cancel stored them; and `ended_by` | left out |
| `bookings.detail`, `cancelled_online` | `true` when the customer cancelled online herself (any rule) | left out |
| `bookings.cancel` | `verdict`, `refund_paise`, `email` | as before |

`ended_by` (RD-49: for the first column only) is `{"at": <when the move was made>, "asked_by": "visitor"}` when a move saved as the customer's own came too late and so ended the right to a refund; absent otherwise. It is there so that a move saved under the wrong name is noticed: the room can say which move it was. It stays beside a `full_until` too, when somebody else's later move opened the refund again for a while: the refund is then possible until that moment, while the free move stays used (`free_move` false).

`verdict` is one of `refund`, `new_time_or_refund`, `move_or_nothing`, `no_refund`, `ask_who` (nobody said who asked, before the start) and `customer_or_astrologer_absent` (nobody said, after the start). `refund_paise` is what is still owed (what was paid less what was already returned), 0 where nothing is, and `null` for the last two. What was returned is the larger of what the payment's own summary says and the sum of its processed refunds, because either can be known first. It says what the rule promises; the refund itself stays the owner's own act (RD-59), and a refund item opens as before whatever the verdict. The database gives the first column's members only to the scopes it names (`refund_scope`, 094), and `plug_filters.py` takes them out once more for any other client's key (RD-49).

### 15.3 Part B — built in chunk 02 (room map §9.2; migration 068, `plug_actions_b.py`)

| Action | Body | What it does | Kind | Scope | Roles | Features | Old format |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `site.state` | `{}` | One read for the website's head, Needs a look and Home (`studio_site_state`, 068): `booking` (`enabled`; in owner scope also `switch`, `control_control_status` with the generation and revision `site.booking` names), `timezone`, `today`, `providers` in scope (`id`, `names`, `status`, `shown`), `counts` (today and the next seven days' confirmed bookings, with `bookings.see`), `items` (room map §7, each only with its kind's feature: `refund_to_make` and `payment_case` for the master and for a key that works the refunds (§7, 094); `approval`, `record`, `record_delivery`, `payment_account` (`provider_id` `null` for the website's own account, chunk 04) and `team_message` for the master only, and since 081 (chunk 04) also for the master only `channel_not_connected` (`channel`: WhatsApp or SMS switched on while its connection is not ready), `phone_code_not_ready` (`reason` `sms_not_connected` or `code_not_registered`: the phone-code switch on while the code cannot act, so pay-at-the-visit bookings use the "are you a person" check) and `direct_unguarded` (`provider_id`: a person offering pay at the visit while neither the phone code nor a usable "are you a person" value can guard it; Python's alone, §17); `google` for the master, for a client owner only its one person's stopped calendar (room map §9.6 rule 3) and for client staff only their own, with `bookings.change`; `inside_closed_time` and `booking_message` with `bookings.see`; `inquiries` (how many wait) and `inquiry_message` with `inquiries.see`, owner scope only; never, for a client, a `booking_message` to the team's copy, `recipient` `agency` (security review M1, RD-42)), and for the master `figures` (`bookings_today`, `money` per currency paid and refunded in the last 30 days, `inquiries_waiting`). No latest changes and no reasons (RD-49). The items, counts and figures are filtered by the key's features in both layers (§17). Each read rings the worker once; in owner scope a switch change still on its way is published again first (plan §6); so a website's database wakes for `site.state` only when someone opens that website in the room (RD-32; a key with every row Off still wakes it, within the client share of the limits, §5). Client staff: their own provider only. | read | any | all | – (every key; each item with its feature) | no |
| `site.retry` | one of `{"operation_id", "item", "expected_revision", "reason"}` (`delivery:`, `message:`, `enquiry-delivery:` or `payment:` and a UUID), `{"operation_id", "item", "reason"}` (`record:<role>:<booking or enquiry>:<record id>:<sequence>`) | One Needs a look item tried again (room map §9.6 rule 4, in Python, in `plug_open` and in the engine): `delivery:` a booking's email, calendar or record job and `message:` a failed WhatsApp, SMS or team notice need `bookings.change`; `enquiry-delivery:` needs `inquiries.answer` (owners); `record:` and `payment:` the master. `studio_site_retry` (068): the item must be of its kind, in provider scope of the key's own provider, never the agency copy, the team's email copy of a booking notice (`agency`, security review M1) or a team notice for a client; a failed message is queued again as a new row of the same message (`retry:<operation_id>`), refused while its channel is off or not connected or the day's limit is reached. `record:` is `company_sheet_recheck`. Answers `retry_queued` (`check_queued` for `record:`) with the item's new `revision`; `retry_unavailable`, `retry_wait` (a minute), `item_unavailable`, `revision_changed`, `request_conflict` | write | any | all | `bookings.change` or `inquiries.answer`, then the item's own rule | no |
| `bookings.free_times` | `{"claim_id"}` | The move picker (`studio_move_times`, 068; not the public form, CR-M4): exactly the starts `bookings.move` would accept now for the booking's own provider and length, the next 14 days, booking on or off (`times`: `starts_at`, `ends_at`), with the booking's `revision`. Under `legacy_notice` (the booking's own change rule, 071, as for `bookings.move`) a client key keeps the move's late limits (`late_reschedule_used`, `original_time_review_required`, the deadline); the master's list has no deadline (RD-60) | read | any | all | `bookings.change` | no |
| `inquiries.list` | `{"request_id"?}` | `plug_inquiries` (068): the inquiries, newest first (at most 100: `request_id`, `received_at`, `subject`, `name`, `answered`, `revision`), and `open`, the one named (else the newest) with its `enquiry`; opening one writes the access record `inquiry_opened` naming it (§20); no review notes or who wrote them (RD-49) | read | owner | owners | `inquiries.see` | no |
| `inquiries.answered` | `{"operation_id", "request_id", "expected_revision", "reason"}` | `studio_inbox_review` for `enquiry:<request_id>` ("Mark as answered", "Reply on WhatsApp", "Reply by email") | write | owner | owners | `inquiries.answer` | no |
| `payments.list` | `{"before"?}` | `plug_payments` (068): for the master and for a key that works the refunds (§7, 094) `to_do` (`refunds`, the refunds to make from 063's `booking_refund_items` with the refund Razorpay reported beside each, since 088 also `verdict` and `refund_paise` where the cancel it belongs to stored them: `refund_paise` is what was owed at the cancel and never changes, `refund_seen_paise` everything returned so far, also before the cancel, so what is still to give back of a full refund is `amount_paise` less `refund_seen_paise`; since 091 an item closes by itself, without an email, when Razorpay says that exactly `refund_paise` went back and with it the whole payment; and `cases`, the payment cases: `case_id`, `reference`, `claim_id`, `name`, `amount_paise` (the booking's fee), `currency`, `reason`, `resource_kind` and `resource_status` (its refund's or dispute's), `revision`, and since 093 the payment it is about: `payment_id`, `paid_paise`, `returned_paise` (what went back; a refund that failed did not; in doubt the higher figure) and `paid_at` (since when the website knows it was paid), all four null while no money was seen taken; `site.state`'s `payment_case` items carry the same), `figures` (per currency, paid online and refunded in the last 30 days) and `items` (each payment accepted online and each refund seen as a minus line, newest first, 100 a page; `before` is the `next_cursor` of the page before) | read | owner | owners | `payments.see` | no |

Part B also extends four actions of §15.2 (their part A forms are unchanged):
- `bookings.find` takes one of `{"mobile"}` (with its country code), `{"email"}` or `{"name"}` (at least three letters, case- and accent-insensitive, any part of the name): `plug_booking_search` (068; 070 for the provider scope), every role in its own scope (a team member's key only its own provider's bookings, the bound applied before the limit of 50), bookings from 366 days back to 366 days ahead, at most 50, the latest first; each search writes one access record `searched`.
- `payments.done` takes `{"operation_id", "kind": "refund_owed", "reference", "outcome"}` for a refund to make (ruling P-R2): `outcome` is `refund_made` or `no_refund`; `plug_refund_close` (068) writes `outcome`, `closed_at` and `closed_by` once (091 writes them itself, as `refund_made` and `razorpay:<rfnd_… or pay_…>`, for exactly the refund the cancellation owes, and opens the item again if that refund fails), answers `refund_closed`; the same outcome again answers what was saved, another `409 request_conflict`.
- `website.read` adds, for the master, `connections.payments`: each person's payment account that is not retired (`provider_id`, `state`, `mode`, `problem`, `next_check_at`; never a key), `plug_payment_accounts` (068); the website's account (chunk 04 A3, RD-90: people whose `payment.account` is `website`) is listed last, with `provider_id: null`.
- `connections.finish` prepares the workbook after the approval of `client_sheet` or `agency_sheet` (CR-S10) and adds `workbook_url`; if that step fails the approval stays saved and the step's refusal is answered; the same call with the same attempt runs only the preparation again.

### 15.4 Chunk 03 — client staff's own

A team member's key (`client_staff` with `prv`) reaches these through the provider session's own database functions (070), never through the owner's, and only for its own provider. The rows of §15.2 give their bodies; the table says what is different for the key.

| Action | For a team member's key | Feature |
| --- | --- | --- |
| `hours.read` | Its own person: `id`, `names`, `status`, and its profile's `revision`, `hours` and `contact_hours` | `hours.see` |
| `hours.save` | Its own person's profile at its revision; only `hours` and `contact_hours` may change; `provider` must be its own (else `not_allowed`); `contact` and `answering_phone` are left out (kept as saved) or, if sent, must equal the saved values, refused in the database as well as in `plug_open`; the record names the key's own session, never the operator | `hours.change` |
| `bookings.find` | By booking number, by reference, or by name, mobile or email, inside its own provider's bookings; each search writes one access record `searched`; `payments` is always an empty list, there is no count of open payment cases, and a receipt (by number, and in `bookings.detail`) has no payment facts | `bookings.see` |
| `bookings.correct_contact` | Its own provider's bookings only, checked by `plug_open` and by the correction itself; under the same proof rule and limits as the owner (§15.2); since 078 (chunk 04, RD-89) no number has a limit of open direct bookings | `bookings.change` |
| `connections.link` | Without `reference` only; `resource` is its own provider's calendar, and only while that calendar's connection needs approving again; never a Sheet or the agency copy | `bookings.change` |

- **Both layers** (room map §9.6): Python checks the role, the person and the members before the lease opens; `plug_open` and each database function check them again, with no Python in front of them; the shared vectors are `tests/fixtures/plug/sections.json`. Another provider's profile, booking, claim, reference, number or calendar answers exactly as a missing one and changes nothing.
- **A key whose person is archived or not yet live** (`draft`) is refused every write (`403 not_allowed`), in both layers.
- **Refusals** answer exactly the codes an owner key gets for the same case (§19): a stale revision `409 company_state_changed`, an invalid or incomplete profile `422` with the engine's code, `422 read_too_large`.
- **Not for a team member's key:** any person's contact lines (`website.save`), inquiries, `connections.finish` (an approval the key asks for is installed at once, §15.2; one that was not stays the master's), a calendar's first connection, and anything about the website's settings or payments.
- **The same limits apply:** the website's daily message limit counts a team member's contact corrections too (the per-phone limit of open direct bookings is gone since 078, RD-89).

### 15.5 Never through the plug

- page and asset routes;
- `/api/internal/*`;
- webhooks;
- the browser steps of a Google approval (the approval page, `owner-start`, `connect-start`, `callback`);
- the public booking and contact routes;
- people, keys and passwords (the room's own);
- anything not in this catalogue.

### 15.6 What the room's pictures show that this contract does not do

| In the pictures | Here |
| --- | --- |
| Home reading every website's figures | `site.state` (part B), read when the master opens Home, never by a timer (RD-58) |
| A note to the visitor when cancelling | The reason never reaches the visitor's message (RD-49) |
| The refund amount | The engine records that a refund was made and seen, not its amount |
| A website-owner key limited to one provider's bookings | Not available: a client owner sees the whole website. A team member key (`client_staff` with `prv`) is the way to show one provider's bookings |
| An approval link that "works for 24 hours" | Ten minutes, installed at once when Google answers (§15.2) |

### 15.7 Chunk 04 — the channels the room runs (081, `plug_actions_messages.py`)

The master's only: the roles `master` alone, no feature, owner scope (no feature name and no key-editor row is added, RD-56, RD-57). They run the team's own steps (`python -m tools.messages`) with the website's own hosting values; no answer carries a key, the MSG91 authkey, a report key or a practice recipient. `channel` is `whatsapp` or `sms`. A repeated `operation_id` is safe: the three connection steps set a state, and a pack whose digest is the current pack's answers that revision again (`messages.pack_load`, `messages.ids`). Besides the refusals in the table, a write may answer `invalid_request` (422; the engine refused the reason), the three connection steps `connection_refused` (422; the writer refused a value), and `messages.check` `mode_changed` (409; the deployed message mode changed since the channel was connected: connect again). `messages.channels` (each channel on or off) stays a `website.save` member with `website.change` (§7); the grid, the limits and the reminder hours stay the master's.

| Action | Body | What it does | Kind | Scope | Roles | Features | Old format |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `messages.state` | `{}` | `{"code":"ok","channels":{"whatsapp":C,"sms":C},"pack":P or null,"today":{"sent","limit"},"phone_code":{"switch","effective"}}`, with `C` = `{"declared","connection":"ready"/"disconnected"/null,"mode","sender","checked_at"}` and `P` = `{"revision","digest","loaded_at","languages","templates":{"whatsapp","sms"},"registered":{"whatsapp","sms"}}` (`plug_messages_state`, 080) | read | owner | master | – | no |
| `messages.connect` | `{"operation_id", "channel", "reason"}` | One authenticated MSG91 read, then the channel recorded `ready` in the mode the installation accepts (`plug_messages_record`, 080): `{"code":"connected","channel","mode","sender"}`. Refusals: `channel_not_declared`, `msg91_missing`, `mode_not_declared`, `practice_recipients_missing`, `credentials_refused` (422), `provider_unavailable` (503) | write | owner | master | – | no |
| `messages.check` | as `messages.connect` | The read again: a refused authkey records the channel disconnected; an outage changes nothing: `{"code":"checked","channel","state","mode"}`; also `not_connected` (409) | write | owner | master | – | no |
| `messages.disconnect` | as `messages.connect` | The channel recorded disconnected (its messages are recorded as not sent from then on): `{"code":"disconnected","channel"}` | write | owner | master | – | no |
| `messages.pack_load` | `{"operation_id", "pack", "reason"}` (body limit 1,114,112 bytes) | A new pack revision (`plug_messages_pack`, 080, through `configure_message_pack`): `{"code":"loaded","revision","digest"}`. Refusals: `message_pack_invalid` (422, with the place), `message_pack_meeting_words_missing` (422) | write | owner | master | – | no |
| `messages.ids` | `{"operation_id", "rows": [{"pack_template_key", "submit_digest", "name"?, "language"?, "flow_id"?}], "reason"}` (1 to 1,000 rows; body limit 135,168 bytes) | The current pack with the approved template ids recorded, as a new revision: `{"code":"loaded","revision","digest","recorded"}`. Refusals: `messages_ids_template_unknown`, `messages_ids_wording_changed`, `messages_ids_row_invalid` (422), `message_pack_missing` (409) | write | owner | master | – | no |

## 16. Writes, retries and operation ids

Every write carries `operation_id`. The plug records it with the request; the engine keeps its own replay rules per operation. A retry uses a new `jti` and the **same** `operation_id` after:
- `503 plug_unavailable`;
- `409 lease_ended`, once.

The room never loops: after the one retry described in §19, it stops and tells the person.

## 17. The agency copy, the master's members, and nobody's history

- **The agency copy stays invisible to clients, in both layers.**
  - `plug_open` receives the resource or record role a request names and refuses `agency_sheet` and `agency` for client roles (`not_allowed`), as Python does first.
  - `resource_connection_status` (re-made in 063), `plug_sheet_status` and `plug_settings` themselves leave the agency copy and the master's settings members out for the client identity.
  - A client role reads no connections at all (`website.read` gives them to the master only), and `plug_filters.strip_agency` removes every `agency_sheet` item from every part B answer built from the engine's Google and record reads.
  - Nothing in any answer mentions that something was left out. There is one test per action.
- **Nobody's history (RD-49).** No answer says who changed a booking, or that it was changed (one exception, for the master since 088 and for a key that works the refunds since 094: who asked for a cancellation under `refund_then_move`, and the customer's late move that ended its refund, §15.2): the website leaves a booking's `history` out of every answer, for every role (`plug_filters.without_history`), and lane D's 063 stops the engine making it. A closure's own reason is shown to nobody (the room sends a standard reason). Who did what stays in the website's own database (its action records and `plug_requests`), read by the team's agent only when the owner asks.
- **Rules checked in one layer only,** because the other cannot know:
  - These answer filters run in Python only: a looked-up booking's payment observations and its count of open payment cases, and a receipt's payment facts (`bookings.detail`, `bookings.find` by number), only with `payments.see`; no history for anyone. The database does not know a key's features when it answers those reads.
  - `site.state` is filtered in both layers (security review L3): `plug_open` keeps the key's effective features on its lease (`plug_leases.features`, 065; none for the master), `studio_site_state` (068; 070 bounds a provider's failed booking messages to her scope before their limit of 200) leaves out each item without its kind's feature and the counts without `bookings.see`, and Python's `state_for` filters the answer again; the team's email copy of a booking notice is left out for clients in both (M1). The lease keeps the features of its latest request, so while the room changes a key's grants with two requests in flight the database may briefly filter by the other token's features; Python filters each answer by its own token, so a client sees at most the intersection (the re-check's N1).
  - A client role's cancel only at or after the start (`cancel_not_started`; before it too for a key that works the refunds, 094), and at most 30 days after it (`cancel_too_late`, security review L1), are the engine's own rules: Python does not know the booking's start. The plug passes both codes on (409); the shared vectors run in both test layers (`test_sql_days_off`, `test_plug_days_off`). A booking's `can_cancel` (`bookings.detail` and every answer built on `staff_appointment_answer`) follows the same two bounds, so the room never offers a cancel the engine refuses (the re-check's N2; 068 re-made the function, 071 last, reading the booking's own change rule); Python passes the flag on as the engine computes it.
  - The public read's size limit (120,000 bytes of the read as it is served, counted for the largest read the saved settings and profiles can give; `read_too_large`) is the database's alone: only the database can compute the read. Python refuses a settings save early only when the document alone certainly makes the read too large; otherwise the database decides inside the saving transaction, and nothing is saved when it refuses.
  - A looked-up booking's payment observations and a receipt's payment facts: for a team member's key the database also leaves them out (in provider scope `payments` is an empty list with no count of open payment cases, `entry_studio_booking_lookup`, 070, security review 03 S-2; and the receipt has no payment facts, `staff_booking_facts`, 070, S-7), so for staff that rule holds in both layers; for a client owner it stays Python's, as above.
  - `site.state`'s `direct_unguarded` (chunk 04, D4) is Python's alone: whether the host holds a usable "are you a person" value (`BOOKING_TURNSTILE_SECRET`) is out of the database's sight. The master's `studio_site_state` answer carries `direct_guard` (the effective phone code and the listed people the read offers `direct`); Python turns it into items while no usable value guards them and removes it from every answer, so no key ever sees it.
  - `asked_by` is checked in both layers (a cancel: the master any of four words, a key that works the refunds `visitor` or `provider`, 094, any other client's key none; a move, 088: the master any of the four, a client's key `visitor` or `provider`); that a key that works the refunds must give it before the start is the database's alone (`invalid_change`); that it never appears in any answer but the `cancellation` of a `refund_then_move` booking (§15.2) is a property of every answer, tested by a search of every answer, email payload, record copy and plug answer.

## 18. What the room relies on

The room never sees a lease, a session or a key-ring value. It relies only on: the refusal codes (§19); `plug.hello`'s answer; each action's answer; and the order of §4.

## 19. Refusals, and what the room does

| What happened | The website answers | The room does |
| --- | --- | --- |
| No plug (keys or issuer absent or unusable) | the same answer as an unknown address (§4 step 1) | Shows the website as not connected |
| Any request-shape, token, claim or body-member failure (§1–§5); a replayed `jti`; an existing lease's `sst` or `sxp` differing from the token's, or a new lease of a room session with another start; a session start in the future | `401 plug_refused` | "This website did not accept the request"; never retries |
| The plug is shut | `403 plug_shut` | Shows the website as shut |
| Role or features do not allow it; a save touches a member another save owns, or one the key may not change; any client action on the agency copy; a staff closure outside its own provider; a client owner's connection link other than its one person's stopped calendar; a staff member of an archived provider | `403 not_allowed` | Never offers that action to that key; if it happens, a plain message, no retry |
| A signed-out room session; one that began at or before the last restore or shut; one past its eight hours | `403 sign_in_required` | Asks the person to sign in again |
| The engine refuses the lease's session otherwise | `409 lease_ended` (the website ends that lease) | One retry; then stops |
| The saved settings are not format 3, for an action without "Old format" | `409 settings_format_old` | Shows the website as waiting for its move |
| A save naming a revision other than the saved one | `409 company_state_changed` | Reads again and shows what changed |
| A body value the engine's route rules refuse | `422 invalid_request` | Shows the field to correct |
| A save that would make the website's public read pass its limit (`fees.save`, `website.save`, `hours.save`) | `422 read_too_large`; nothing is saved | Says the booking page would be too large to load; to a key that can change only hours, also that the team can shorten the website's text |
| A save that newly offers a way to talk for which the website's message pack has no words (`fees.save`, `website.save`; 090) | `422 way_words_missing`; nothing is saved | Says that the message words for this way must be loaded first (the team's step, [format-3-messages.md](format-3-messages.md)) |
| Engine refusals (revision or operation changed, time taken, a client's cancel before the start (`cancel_not_started`; not of a key that works the refunds, §7) or more than 30 days after it (`cancel_too_late`), a late move (`late_reschedule_used`, `original_time_review_required`), an item that cannot be tried again now (`retry_unavailable`, `retry_wait`, `item_unavailable`), input refused, and the codes a Google or settings step gives) | passed through, with the engine's own code and status | Shows the engine's meaning |
| A limit, or the failure limiter | `429 please_wait` with `retry_after` | Says so; waits |
| A database or function failure, a timeout, any unexpected failure | `503 plug_unavailable` | A retry with the same `operation_id` is safe |

## 20. Records and retention

- **`plug_requests` is each website's processing log for the plug** (India's DPDP Rules r.8(3)).
  - It holds: when; the `jti` digest; who in the room (`sub`); role; provider; action; kind; `operation_id`; the booking it concerned (resolved from the body's claim, reference or case); the session (its digest only); the lease; the recorded `auth_time` and `amr`; and the outcome code.
  - It holds every request that reached the database, apart from the requests refused by a limit beyond the cap of §5.
  - It holds no token, no body, no reason and no customer detail.
  - It is kept at least one year from 13 May 2027 and removed by the existing daily removal pass 366 days after the request; never after 30 days.
- **Leases, their session rows and sign-out marks** go the same way, 366 days after they end.
- **The engine's access records** (`staff_access_events`, 060, kept 366 days by the same pass) say what was read about people, never who in the room: a booking opened, moved, cancelled or found; a range or month listed (`ranged` also when a close's replay lists anyone, security review L4); a search (`searched`); and an inquiry opened with its whole message (`inquiry_opened`, naming the inquiry, L4). `plug_requests` does not name the inquiry: the access record of the same moment does.
- **The engine's own action records** keep their company identity or the provider as the actor, joined to the room's person by `operation_id` when the owner asks the team's agent. A cancel that named `asked_by` keeps it on its own action record, kept and removed with that record; it is read only by the team's agent when the owner asks (RD-49).
- **Logs** hold the `jti` digest, the action and the outcome code only: never a token, a body, a reason, an address or a personal detail.
- **No foreign key** joins `plug_requests`, `plug_leases`, `plug_sign_outs` or the session rows to each other, because the daily removal pass deletes them in any order.

## 21. Each website's hosting values

| Value | Holds | Kind |
| --- | --- | --- |
| `BOOKING_PLUG_ISSUER` | `<room origin>`: `https://` + host, no path, no trailing slash. Read by the token's `iss` check (§2) only; no answer carries it | plain |
| `BOOKING_PLUG_KEYS` | `{"keys":[…]}` with one or two public JWKs: `kty` `EC`, `crv` `P-256`, `x`, `y`, `kid` (equal to the key's RFC 7638 thumbprint), `alg` `ES256`, `use` `sig`. Any private member (`d`) makes the value unusable | plain |

- While either is absent, empty or unusable, every `/api/plug/*` address answers as an unknown address (§4 step 1, §22).
- **Rotation:**
  - Normally: add the next key (two keys at most), redeploy, the room switches `kid`, and the old key is removed a day later.
  - After a suspected break-in: replace the keys with a new one only (the old one removed at once, not a day later) and redeploy, before `tools/plug.py reopen` (§23).
  - The website reports its configured key thumbprints (public) to its own database with every plug request that reaches it.
- **Kept for the plug:**
  - `BOOKING_COMPANY_SESSION_KEYS` and `BOOKING_PROVIDER_SESSION_KEYS` (the lease digests, §9.1);
  - the company and provider logins' database values;
  - `BOOKING_MESSAGE_VALUES_KEYS` (the visitor's phone code uses it).
- **Removed with the sign-ins:**
  - `BOOKING_COMPANY_SECOND_STEP_KEYS`;
  - `BOOKING_PROVIDER_CODE_DIGEST_KEYS`;
  - `BOOKING_STAFF_SESSION_KEYS`;
  - `BOOKING_STAFF_DATABASE_URL`: the studio's old staff login is no longer connected and, since 064, can run no function. The login itself is kept, so existing installations still register and upgrade.
- The configuration evidence reports whether the plug is configured and usable, never a value.
- The website never fetches anything from the room; keys arrive only as hosting values.

## 22. What the website no longer has

| Address | Answers |
| --- | --- |
| `/studio`, `/studio/calendar`, `/enquiries-studio` (the two pages clients used) | `404`, exactly as an address the website never had, whether or not `BOOKING_PLUG_ISSUER` is set |
| `/company/*` except the approval page `/company/google-repair` | `404`, exactly as an address the website never had |
| `/api/company/*` except the approval steps (`/api/company/google-repair.js`, `/api/company/resources/owner-start`, `/api/company/resources/connect-start`, `/api/company/resources/callback`); `/api/provider/*`, `/api/studio/*`, `/api/enquiry-studio/*` | `404`, exactly as an address the website never had |
| `/api/plug/*` | this contract. It keeps working while booking is off, and stops during a restore, a handover and maintenance |

- **The room is never named and never pointed to.** No answer of the website carries the room's address, `/admin` is an address the website does not have, and no old address can be told from one the website never had. People reach the room by its own address, given to them with their key.
- **The approval page keeps its address,** because changing it would change every client's Google settings. It carries its own style (no other address), has no issuing section and links to nothing else. The words the page shows are neutral:
  - asking: "Approve this permission with the named Google account. The link works once and expires after ten minutes.";
  - after approving: "Your approval was received. You can close this page.";
  - on failure, whatever the reason: "The approval was not saved. Please ask for a new link."

  These are the page's words, not the steps' own: a refused step answers JSON (`code`, `message`) with the application's general message, "Please refresh this page to continue.", which the page never shows. Refreshing does not help there, so that message is no guide. A person meets it only when Google's answer comes back for an attempt the website cannot find (already answered, or begun in another browser); a new link is the way on there too.
- **Stored human passwords are cleared** (`064`). Every company password hash is emptied and the credential disabled, and no credential can hold a password or a set-up again. No credential row and no sign-in record is deleted; sign-in records are kept at least a year.
- **Old staff sessions are gone.** The engine names no actor for any place but the owner's support area, and the studio's own staff sessions are gone. The old staff login can run no function.
- **A shut, and reopening.** Every shut by the operator tool (§23):
  - ends every lease;
  - refuses from then on every room session that began at or before the shut (`sessions_after`);
  - makes a rotation of the room's signing keys due.
  
  `tools/plug.py reopen` then answers `rotation_required` (printed as `plug_rotation_required`) and changes nothing, until the redeployed website has reported plug keys sharing none of those it held at the shut. (When the website had reported no keys before the shut, any keys reported after it count; the operator checks them with `status`.) Tokens signed by an old key then fail anyway, because that key is no longer configured.
- **The restore barrier** (re-made in `064`):
  - ends every lease, with its session row;
  - records the restore's time, so every room session that began at or before the restore is refused from then on (`restored_at`);
  - shuts the plug, because a restore can lose a sign-out mark.
  
  A restore does not by itself make a key rotation due. The operator checks the room and `tools/plug.py status`, then reopens.

## 23. The operator tool, `tools/plug.py`

The tool runs only on the team's own computer, through the website's database owner login. The address comes from an environment value or a hidden prompt; it is never an argument and never printed. Every step prints one JSON line with no personal details. The step-by-step guide is `docs/plug-operator.md`. People, keys and passwords live only in the room: the tool adds and removes nobody.

| Step | Does |
| --- | --- |
| `shut` (one website, or `--all` with database addresses on a pipe) | Shuts the plug without the room (for a broken-into room), as described in §22: every lease ends, every room session begun before the shut is refused from then on, and a rotation of the room's signing keys becomes due |
| `reopen` | Reopens a shut plug. After a shut it is refused (`plug_rotation_required`) until the deployed website has reported room-key thumbprints sharing none with those it held at the shut |
| `status` | Whether the website's two plug identities exist and are on; shut or open, by whom and when; the restore time and the session cutoff; the rotation (`not_needed`, `required` or `recorded`) and the room-key thumbprints held at the shut and reported now; the limits; leases alive; the last requests' actions and outcomes |
| `booking-off --reason "<5–300 characters>"` / `booking-on` | **The emergency switch-off.** It runs the engine's own switch body through a maintenance-only function, with the actor `operator` (never a copy of it), then rings the website's worker so the public pages follow within about a minute. If the ring fails, the worker's next tick publishes the change. |
| `limits --reads <n> --writes <n> --hourly <n>` | §5 (1–6,000 reads, 1–600 writes a minute, 1–100,000 requests an hour) |

## 24. What a broken-into room or a stolen signing key can and cannot do

This section is exact as built. *A stolen signing key* means the room's private token key in someone else's hands.

**What must be protected.** Since RD-48 the website no longer checks a second proof itself. **The room's server, which holds the signing key, and the master's mailbox** (his emailed sign-in code) are the two things to protect: the mailbox's own two-step sign-in on, and the signing key only in the room's server settings.

**With the signing key** (and a person's id, role, provider and features, which the room knows):
- It can act at a website as any person in any role the token claims, within the features it claims, for up to eight hours from a session start it chooses, until that website's next shut or restore. Every request is one 60-second, single-use token bound to its method, address and body, and is written in the website's `plug_requests`.
- It can make every change the role and features allow, the master's included.

**It cannot:**
- act at a website whose plug is shut (`tools/plug.py shut --all`), or reopen one: reopening waits until the room's signing keys have been replaced on that website (§22);
- act in a room session begun before that website's last shut or restore;
- reach the website through anything but the plug: no other address answers for the room, and the website keeps no password;
- use a lease from a website's database or backups, which hold only the session's digest, never the session id;
- see or touch the agency copy, or the master's settings members, through a client key, or act outside the role, the provider filter and the features its token claims (the website checks them itself, in both layers);
- reopen a signed-out session at a website.

**The website's own defences** are the single-use 60-second token bound to the method, the address and the body (§2, §5), its record of every request (§20), the shut switch, and key rotation (§21, §22).

## 25. Versioning

This is contract version 1 (`ver: 1`; `plug.hello` answers `"contract": 1`).
- An added action that changes nothing else extends version 1 and appears in `plug.hello`'s `actions`.
- Any change to the token, the checks, the features or an existing action's meaning is a new version, served side by side under `/api/plug/v2/` until every room has moved.
- A later version may bind each lease to a key the room session holds.

---

## Appendix A — the JWK thumbprint (RFC 7638)

`kid = base64url(SHA-256(UTF-8 of {"crv":"P-256","kty":"EC","x":"<x>","y":"<y>"}))`, with exactly these members in this order and no whitespace. The website computes it for each key in `BOOKING_PLUG_KEYS` and refuses the value if a stated `kid` differs.

## Appendix B — an example token payload (invented values)

```json
{"iss":"<room origin>","aud":"plug:0f8a6c1e-3b2d-4c5e-9a7b-1d2e3f4a5b6c",
 "sub":"8d0c2f7e-5a41-4b9e-8c3d-6e2f1a0b9c87","rol":"client_staff","prv":"provider-2",
 "grt":["bookings.change","bookings.see"],
 "sid":"3f1c…(64 hex)…","sst":1796514900,"sxp":1796543700,"iat":1796515200,"exp":1796515260,
 "jti":"q9V2mXcY4bN0tR7wLs1eKg","htm":"POST",
 "htu":"https://<website host>/api/plug/v1/bookings.cancel",
 "bdh":"bT8l…(43 characters)…","axn":"bookings.cancel","auth_time":1796514900,
 "amr":["pwd"],"ver":1}
```

## Changes before the seal

- 2 December 2026 (lane P of chunk 02): version 1 changed in place before any room used it (development stage): the passkeys, the sign-in proof, the per-request touch, the website's people and keys, the policy table, the cool-off, the key-change alerts and `BOOKING_PLUG_RP_ID` removed (RD-48), the required claim `sst` with one start per room session (CR-S1), every accepted request fresh (P-2), the refusal `sign_in_required` in place of `proof_required`, `proof_refused`, `touch_required`, `touch_refused` and `fresh_required`; the twelve features and the catalogue regrouped to the room's screens (RD-57, room map §9), each save owning its own members (CR-M3), `plug.shut` through the room removed.
- 8 December 2026 (chunk 03): a team member's key reaches its own hours, its own bookings' contact corrections, finding its own bookings by reference and search, and its own calendar's link, in both layers (§8, §15.4; §15.6's row removed); a profile save may leave out the contact lines, which stay as saved; `bookings.cancel` takes the master's optional `asked_by`, stored and never answered; the saves refuse `read_too_large` (422) when the public read would pass its limit (§19); a booking moved from a 1.x website is found by its reference and by the number the move gives it; `bookings.move`, `bookings.cancel`, `bookings.free_times` and the detail's `can_cancel` and `can_reschedule` follow each booking's own change rule (the settings it was booked under, 071), not the website's current one. The engine serves format 3 only since 072 and 073; the plug is unchanged by that (`plug.hello` still names a saved document's format, and every action without "Old format" (§15.1) answers `409 settings_format_old` while a moving website's settings are not yet converted). After chunk 03's security review and editor pass, 070 also makes the database leave out every payment fact for a team member's key (a looked-up booking's payments and count of open payment cases, a receipt's payment facts; §17), counts only her own provider's open direct bookings in the per-phone limit of her contact corrections (§15.4), and bounds `site.state`'s failed booking messages to her scope before their limit of 200 (§17). 074 and 075 change no plug answer.
- 16 December 2026 (the room's session 06, RD-121, 083): `website.save`'s profile part (and any profile save) keeps a person's saved `hours` and `contact_hours` when the body leaves them out, as it already kept the contact lines, so the Website screen saves contact lines without the hours (§7); `plug.hello` gains `features`, which names `filled_profile` (§15.2). No action, feature name, key-editor row or refusal code is added.
- 15 December 2026 (chunk 04, lane G, 081): six master-only rows for the channels the room runs (§15.7; the body limit of `messages.pack_load` is 1,114,112 bytes and of `messages.ids` 135,168); `bookings.close_time` takes an optional `public` part (a person's leave, or the website's named closed day), shown in the public read, never with its reason; `bookings.detail` and `bookings.range` carry the booker, the age, the guardian's agreement, the chosen way of paying and the reminder's state; `website.read` and `website.save` carry `lookup` and `ages` for a client with the Website screen; `site.state` gains `channel_not_connected`, `phone_code_not_ready` and `direct_unguarded` for the master, and the website's own payment account (`provider_id: null`); `direct_per_phone` and the per-phone limit are gone (076, 078, RD-89). No feature name and no key-editor row is added.
- 23 December 2026 (release 2.0.0-rc.3, 085, 088, 090): additions only, no action, feature name or key-editor row. `bookings.move` takes an optional `asked_by`; `bookings.detail` and `bookings.range` carry `contact_channel`, and a `refund_then_move` booking's detail `cancellation` (and, for the master, `cancelled_online`); the master's `bookings.cancel` answer and refund items say what the cancel meant, and the master's `cancellation` names the move that ended a refund (`ended_by`) (§15.2); the members `fees`, `contact_rule`, `email_required`, `notice_bands` and `self_cancel` have their rows, and `"fees": null` takes a service's own fees off (§7, §15.2); a save that offers a way without words answers `422 way_words_missing` (§19); a contact correction can answer `422 invalid_details` and `422 contact_unavailable`; `plug.hello`'s `features` names the ten behaviours of this release (§15.2).
- 25 December 2026 (release 2.0.0-rc.5, 093): additions only, no action, feature name or key-editor row. `payments.done` takes the kind `kept`, with the refusal `payment_not_kept` (§15.2); each payment case of `payments.list` and `site.state` names its payment and what was paid with it and went back (§15.3); `plug.hello`'s `features` names `payment_kept`. A chat or a call has its own calendar copy now, so one that does not succeed is a `booking_message` item of `site.state` (`channel` `calendar`) as a visit's is, and `site.retry` tries it again. `site.retry` starts the count of attempts afresh, so it also works for an item that had used up its 20.
- 27 December 2026 (release 2.0.0-rc.7, 094): additions only, no feature name or key-editor row. The setting `owner_refunds` (§7), the master's, and the name of the same word in `plug.hello`'s `features` while it is on: a client owner's key with `payments.see` then reads the refunds to make, the payment cases and the whole meaning of a cancellation, closes them with `payments.done` (whose catalogue row is now the owners', with `payments.see`), and with `bookings.change` cancels before the start, naming the customer or the person booked. Off or left out, every answer is as before.
- 27 December 2026 (release 2.0.0-rc.7): the website's `/admin` redirect to the room (15 December, RD-74) is gone. The room's own address is the only way in; `/admin` is an address the website does not have (§22). No hosting value changes.

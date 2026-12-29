# Upgrading an installed 2.x website to this release

For whom: the team member who takes a website that runs 2.0.0-rc.2, 2.0.0-rc.3, 2.0.0-rc.4, 2.0.0-rc.5 or 2.0.0-rc.6 to
2.0.0-rc.7 in place, with its bookings, settings and messages. A 1.x website moves another way ([move-from-1x.md](move-from-1x.md)).

The project folder is the website's own folder, the one holding `appointment-system/` and `appointment-settings/`; run
every command from inside it. The names here are invented.

## In short

1. The new package goes into the website's repository, **not published yet**.
2. `install-schema` upgrades the database. The website of before keeps running on it, with online booking on.
3. The website is published.
4. The worker is published and bound to the new release, at once.
5. Checks. Then the message pack with the new lines, and only then the new settings.

**Online booking stays on the whole time.** The database goes first because the earlier website works completely on the
upgraded database, while the new website on a database of before can do everything old and nothing new.

**From 2.0.0-rc.6** the same steps. 094 (2.0.0-rc.7) adds this to the database:

- the setting `owner_refunds`: the person who takes the bookings sees and closes the refunds in the room and cancels
  before the start ([format-3-booking.md](format-3-booking.md), "Who sends the refunds"). Nothing changes until it is on;
- **the notice of a contact message goes where the booking notices go**, when `resource_notifications` in the project file
  holds one address only; otherwise to `owners.client_email`, as before
  ([format-3-staff-and-interests.md](format-3-staff-and-interests.md), "The general contact message under format 3").
  Look at both before step 2: on a website with a contact form and two different addresses the notice moves from the one
  to the other. Where the business's address was not also the address replies go to, no notice was ever sent before; now it is;
- a contact message of up to 4,000 characters goes out whole in every script, and on a website whose emails have a `look`
  the three emails of a contact message have it too, and the mark above every email is larger
  ([format-3-messages.md](format-3-messages.md), "The look of the emails");
- the person booked, too, can be told that the customer is owed everything after a cancellation, once the message pack
  asks for it (`cancelledTeacher`, state `refund`). No pack made before does, so its messages stay as they are.

No background workflow is rewritten and no new message pack is needed. The website can go back at any time until
`owner_refunds` is saved (section 5).

**`/admin` is gone** (2.0.0-rc.7): it led to the room, whose own address is now the only way in. In step 3 take every rule
for `/admin` out of the website's top `vercel.json` (also from a rule for headers), the line in its `robots.txt` and any
link to it, so it shows the website's own page for an unknown address. A rule left there answers 404 as well, but with
the application's plain answer. `/company/google-repair` is no sign-in: a website whose people connect a Google account
keeps its line ([hosting-source.md](hosting-source.md)).

**From 2.0.0-rc.5** the same as from 2.0.0-rc.6, and newer versions of four packages the release is run with, because
the earlier ones have published security faults (2.0.0-rc.6).

| Package | From | To | The faults |
| --- | --- | --- | --- |
| `certifi` (whom a secure connection trusts) | 2026.7.22 | 2026.11.20 | CVE-2026-144304 |
| `dnspython` | 2.8.0 | 2.9.2 | CVE-2026-114605, CVE-2026-128089 |
| `opentelemetry-api` | 1.45.0 | 1.45.2 | CVE-2026-114603, CVE-2026-126360 |
| `pyasn1` | 0.6.4 | 0.6.5 | CVE-2026-119194 to CVE-2026-119197 |

**From 2.0.0-rc.4** the same steps, and less. Besides the four packages above, 093 (2.0.0-rc.5) adds three things to it:

- a payment that is kept on purpose (paid twice, or another amount) can be closed as kept, not only as refunded
  ([room-plug.md](room-plug.md), `payments.done`);
- text chats and audio calls stand in the person's Google Calendar once it is connected
  ([format-3-meet.md](format-3-meet.md), "Chats and audio calls in her calendar"). A website whose calendar is connected
  already gets the coming ones in step 4, when the worker is bound; the others notice nothing;
- "Try again" on an entry that failed 20 times works: the count starts afresh.

There is no new message pack, so step 5 is the checks; no background workflow is rewritten.

**From 2.0.0-rc.3** the same as from 2.0.0-rc.4, with one fix more (092: a booking or an enquiry waits to be copied into a
Google Sheet only where the website has that sheet; [format-3-meet.md](format-3-meet.md), "A website without the
spreadsheets"). What this guide says of new lines and new settings is for a website that comes from 2.0.0-rc.2.

## What the visitors and the team notice

| When | Visitors | The team |
| --- | --- | --- |
| step 2, `install-schema` | a page that reads bookings in that very moment answers up to about half a second later; nobody is refused | the same |
| between steps 2 and 3 | nothing: every page, payment, code and link answers as before | every screen answers as before; **no daily copy can be made from now until step 4 is done** |
| step 3, publication | what any publication does; someone half way through a booking or a payment finishes it | the room shows the new functions |
| from step 3 until step 4 is done | messages, emails and calendar entries wait, and are sent afterwards; bookings and payments work | the same |

So do steps 2, 3 and 4 one after the other, before the next daily copy, and 3 and 4 within minutes. Nothing that waits is
lost and nothing is sent twice.

One thing may show for these minutes, only where a calendar is connected already, or is connected between steps 2 and 4,
and only for a chat or a call that is booked, moved, corrected or cancelled then: the earlier worker does not know such a
calendar entry, so the room lists it as not in the calendar. Step 4 puts it right by itself: binding the new worker starts
those entries afresh. The booking and its emails are right all the time.

One thing more, only on a website with a contact form whose notice moves to another address (094, "In short"): the earlier
worker does not send to that address, so a contact message finished between steps 2 and 4 stands in the room with its
notice not sent. "Try again" sends it after step 4, within 24 hours of the message. The message itself is there all the time.

## 1. Before

- **Python 3.12 with this release's requirements.** `python` below means the Python of an environment of its own, made
  once in this release's folder: `python3.12 -m venv <environment folder>`, then
  `<environment folder>/bin/python -m pip install --require-hashes -r requirements.lock`.
- Choose a quiet quarter of an hour, away from the daily copy (its two times are in
  `.github/workflows/appointment-database-backup.yml`, in UTC). A copy that is being made holds every table, and step 2
  then stops without changing anything.
- See that the website is well: the last daily copy and the monitor are green, the worker ran in the last hours, and no
  message in the room waits for attention that you cannot explain.
- **Make a restore point at the database's own provider** (a branch, a snapshot or the time to restore to) and note its
  name and time. That is the copy to go back to: it keeps every login and right.
- The website's encrypted daily copy is the second one, for the rows. Make one now: on GitHub open the website's
  repository, then Actions, "Appointment database backup", Run workflow, choose the branch the website is published from,
  and see it turn green, and then "Appointment stored backup verification", which starts after it by itself. Only the release that made a copy can check it,
  so keep the folder of the release installed now.
- Note: the release and the digest installed now (`release.json` in `appointment-system/`: `release`,
  `content_digest`); the commit that is published; the version of the worker that is published; whether online booking
  is on; the number of coming bookings the room shows, and the address of one booking to look at afterwards.
- In the terminal's environment, for every command below and never on the command line:
  - `BOOKING_MIGRATION_DATABASE_URL`: the schema owner's direct address on the declared host;
  - `BOOKING_TEAM_EMAIL`, when the project file names no team address (`owners.agency_email` is not in it);
  - `BOOKING_PERSON_EMAILS`, when the project file holds that word;
  - for the check's look at the sending account, also the host's `BOOKING_EMAIL_CONNECTION`.
- On a new branch, see that the website's `.gitignore` has these two lines, and add them if not. Both stay on this
  computer; without the lines "add everything" would publish the whole earlier package:

  ```
  .appointment-rollbacks/
  .appointment-install.lock
  ```

## 2. The steps

**Step 1. The package, on that branch, not published yet.** From this release's own folder:

```
PYTHONPATH=.:engine python -m tools.install.package upgrade . --target <project folder> --expected-root <project folder> --installation-id <installation_id> --project-id <project_id>
```

The two ids are in `appointment-settings/project.json`. The answer says `"status": "installed"`, the new
`release_digest`, `rollback` (where the earlier package was put; keep it until the end) and `workflows`. Settings and
the website's own files are not touched, but for the background workflows it already has in `.github/workflows/`:

- `written` names those brought to this release, for the website's own branch: none from 2.0.0-rc.3 or later; from 2.0.0-rc.2 the two
  of the daily copy (`appointment-database-backup.yml` and `appointment-backup-validation.yml`), which hand on one more secret:
  `BOOKING_PERSON_EMAILS`, which keeps people's addresses out of the project file
  ([contained-setup.md](contained-setup.md), "The people's addresses"). The secret itself is needed only once the
  project file marks a person.
- `kept` names those the team had changed by hand: they are as they were. See what the release changed, and make the same
  change in the website's own file:
  `diff -r <the rollback folder>/deploy/workflows appointment-system/deploy/workflows`.

Then the website's own `requirements.txt`, from which the hosting installs the Python packages of each publication: every
line of `appointment-system/requirements.txt` stands in it, with the same version (from 2.0.0-rc.5 and earlier the
`certifi` line changes). The packages those bring with them (`dnspython`, `opentelemetry-api` and `pyasn1` among them)
are taken at their newest version when the website is published.

Then the worker's configuration: the file its publication uses, most often `wrangler.jsonc` or `wrangler.json` in the
worker's own folder. `worker.name` in `appointment-settings/project.json` is the `name` in it. From the project folder:

```
sha256sum <the worker's configuration file>
PYTHONPATH=appointment-system:appointment-system/engine python -m tools.install.worker . <the worker's configuration file> --expected-root . --expected-digest <the sha256 above>
```

It answers `"status": "prepared"` with the new `release_digest`, which it writes into the file, and publishes nothing.

Commit it all on the branch: `appointment-system/`, the worker's configuration, `.github/workflows/`, `.gitignore`. Build
the website and look at it as for any publication.

**Step 2. The database.** The website keeps running and booking stays on:

```
python appointment-system/tools/setup.py install-schema
python appointment-system/tools/setup.py check
```

`install-schema` answers `"status": "schema_verified"`, within a few seconds. `check` must now name only
`"missing": ["bind-worker"]`; it answers `incomplete` and ends with exit code 1, which is right here. Do **not** run
`bind-worker` yet: it would stop the background work of the website that is still published.

A website that keeps Google Sheets has their rows already (they come with the move from 1.x), and nothing changes for it.
To be sure, look before this step: `SELECT resource FROM appointment_system.google_resources;` names `client_sheet` and
`agency_sheet`. Copies that wait for a sheet without a row are closed in this step and are not written later.

**Step 3. The website.** Publish the branch the way the website is always published, and wait until the new publication
answers.

**Step 4. The worker, straight after.** Publish the worker with its new configuration, the way it was published before
(with Cloudflare's own tool: `npx wrangler deploy --config <the worker's configuration file>`), then:

```
python appointment-system/tools/setup.py bind-worker
python appointment-system/tools/setup.py check
```

`bind-worker` answers `"before": "other", "changed": true` and the new digest; `check` ends with
`"status": "complete"`. Open the website in the room once: that wakes the worker. Left alone it runs at its next
quarter of an hour.

An email or a calendar entry the earlier worker had in hand at that moment is taken up again about two minutes later. An
email keeps the key by which the provider recognises it, so nobody gets it twice.

## 3. See that it worked

- `check` answers `complete`.
- The booking noted before opens in the room and by its own private link, with the same date, amount and words.
- The room shows the same number of coming bookings.
- The booking page offers times, and one booking on the way the website normally takes goes through.
- The worker's health is green within a quarter of an hour, and messages that waited have gone.
- Run the daily copy by hand once, as in section 1: export and restore check are green with the new release.
- Keep `.appointment-rollbacks/` while somebody may still want to go back (section 5); after that the folder can be deleted.

## 4. When a step stops half way

| What | What it means | What to do |
| --- | --- | --- |
| step 1 is interrupted | the package is swapped whole or not at all | run the same command again; it answers `resumed`, `installed` or `existing` |
| step 1 refuses ("Installation refused. …", "Worker preparation refused. …") | nothing was changed; the sentence says what is wrong | do what it says; a value it names belongs in this terminal's environment (section 1) |
| a command of steps 2 or 4 answers `setup_value_missing` | the value named in `value` is not in this terminal; no database was opened | set it (section 1) and run the command again |
| `install-schema` ends with `setup_failed`, or the connection or the terminal is lost | everything is one transaction: the database is as it was | run `check`: it waits for nobody and changes nothing. When it answers `setup_failed` too, the address is wrong (next row). When it answers `"missing": ["install-schema"]`, something holds the bookings for longer than two seconds: wait a minute (a copy or a long report may be reading) and run `install-schema` again. Run once more after a success, it changes nothing |
| `check` answers `setup_failed` | the database was not reached: the address is another host's, another database's or another login's, or its password is wrong | compare `BOOKING_MIGRATION_DATABASE_URL` with `database_targets.migration` in the project file; it also needs `sslmode=require` or `verify-full` |
| `install-schema` keeps failing although `check` answers | a copy, a report or an open console holds the bookings; `file`, when the answer has it, is the migration it stopped in | end what holds them; the published website is not affected meanwhile |
| step 3 fails to publish | the earlier website is still there, on the upgraded database, and complete | mend it and publish later; the days between do no harm but these two: **no daily copy is made** until step 4 is done, and where the notice of a contact message moves (above) look for new messages in the room |
| the website was published first, by mistake | everything of before works; each new thing answers that it is not available and changes nothing | run `install-schema` now |
| `bind-worker` was run too early, after step 2 | the published website's background work rests; bookings and payments work | go on with steps 3 and 4 at once, or bind the earlier release again (next section) |
| `bind-worker` answers `setup_schema_missing` | the database is not upgraded; nothing was bound | run `install-schema` first (step 2) |
| `check` still names `bind-worker` after step 4 | the row names another release | run `bind-worker` from the folder that was published |

## 5. Going back, and until when

**The website can go back until a new message pack or a new setting has been used** (section 6). To 2.0.0-rc.3 and later
that is `owner_refunds` alone, which only this release knows: save the settings without it first, and the way back is open
again. Until then:

1. publish the commit noted before, and the worker's version noted before;
2. put the earlier package back in the folder (from `.appointment-rollbacks/`, or that commit) and run its own
   `python appointment-system/tools/setup.py bind-worker`. 2.0.0-rc.3's refuses here (`setup_schema_missing`), because it
   accepts no migration later than its own. For that release, run this in the database as the migration login instead,
   with the `content_digest` of its `release.json`:
   `SELECT appointment_system.configure_worker_release('<content_digest>');`

The database stays upgraded: the earlier website works on it completely, and reads every booking made or changed in the
meantime. Two things do not work after going back, so make it short: the earlier package's daily copy refuses
(`backup_source_migrations_mismatch`), and so does its `install-schema`. Where a calendar is connected, coming chats and
calls are listed in the room as not in the calendar while the earlier worker runs, and one that is moved or cancelled then
keeps its old entry in the calendar; the person looks at the website's own list meanwhile. Binding this release's worker
again puts both right.

**Afterwards, only forward** (from 2.0.0-rc.2). Once a new line, a new setting, a chat booking or a new refund rule is
in use, the earlier website refuses to save its settings and fees and cannot show those bookings. Mend what is wrong
and publish again.

**The database itself goes back only as a whole**, to the restore point of section 1, and every booking and payment
since then is missing from it. That is for a damaged database, with booking switched off first, never for a fault on a
page. The encrypted copy made by the earlier release is checked and restored with that release's own folder. This
release refuses it (`backup_identity_invalid`), and because such a copy holds the rows without the logins' rights,
`install-schema` refuses to upgrade a database restored from it.

One thing more, whatever release is gone back to: a contact message's email that this release has prepared and not yet sent
is not sent by the earlier worker when the message is very long or the notice goes to another address than the business's
own. The message itself stands in the room.

## 6. Switching the new things on, afterwards

A day later is soon enough; nothing new switches itself on. In this order:

1. **The message pack with the new lines first.** Change the website's own words by the list in
   [format-3-messages.md](format-3-messages.md), "What to change in a website's own words", build the pack, register the
   new WhatsApp and SMS templates, and load it ([format-3-messages-runbook.md](format-3-messages-runbook.md)). A save that
   offers chat, or a call that may now come on WhatsApp, is refused until the pack in use has its line
   (`way_words_missing`: "Load the message words for this way first.").
2. **Then the settings**, one at a time, each looked at on the page and with one real try before the next.

| Setting | Where in the settings | Save | Who may |
| --- | --- | --- | --- |
| how a call reaches the customer (`contact_rule`), the compulsory email (`email_required`), a longer notice for certain hours (`notice_bands`), customers cancel by themselves (`self_cancel`) | top level | `website.save` | the team, or a key with `website.change` |
| chat among the ways to talk | the service's `meetings` | `fees.save` | the team |
| a fee for each way | the service's `fees` | `fees.save` | the team, or a key with `fees.change` |
| online payment only | the person's `payment.online_only` | `website.save` | the team |
| the refund rule | the person's `cancellation` | `website.save` | the team |
| the person who takes the bookings sends the refunds (`owner_refunds`, 2.0.0-rc.7) | top level | `website.save` | the team |
| the email after a cancellation | `messages.grid.booking_cancelled` | `website.save` | the team |
| hours until 24:00 | the person's hours | `hours.save` | the team, or a key with `hours.change` |

What each one does, with an example to copy: the first row, the refund rule and the hours in
[format-3-booking.md](format-3-booking.md); the fees and online payment only in
[format-3-payments.md](format-3-payments.md).

- **The refund rule comes before `self_cancel`.** A booking made earlier keeps the rule it was made under.
- **`self_cancel` needs `"lookup": "code"`** and is refused without it. Turning that on changes how every customer finds
  her booking: with a code sent to her instead of her name and mobile number ([format-3-lookup.md](format-3-lookup.md)).
- **With `self_cancel` on, the messages must say it.** The starting words tell customers to contact the person to cancel.
  Put `"selfCancel": true` into the words file and build the pack again; the ready lines in the three languages are in
  [format-3-messages.md](format-3-messages.md), "When customers cancel by themselves".
- **Emails in the website's own colours** are no setting either, and can wait: the optional `look` in the words file
  ([format-3-messages.md](format-3-messages.md), "The look of the emails"). Without it the emails stay as they were. Load
  such a pack only after step 4: the worker of before refuses it.
- **People's addresses out of the project file** is no setting, and can wait. A file that names them works on as it is
  (the repository's history keeps the earlier ones in any case). To take them out: first `BOOKING_PERSON_EMAILS` on the
  hosting and in the repository's secrets; then `connect-person` once for each person, which for somebody already
  connected changes only the file; then publish ([contained-setup.md](contained-setup.md), "The people's addresses").

## Proof

`tests/test_upgrade_from_2x.py` runs all of this on PostgreSQL 16 and 18: a database made and filled by the earlier
release's own code (2.0.0-rc.2, 2.0.0-rc.3, 2.0.0-rc.4, 2.0.0-rc.5 and 2.0.0-rc.6, one run for each; some twenty bookings of every kind, messages in hand,
codes, links, settings, the room's sessions), upgraded with the installed copy's own commands while others read and
write, also from a fifth of a second away. No earlier row changes but the list of installed files and, in step 4, the
worker's release (and, on a website without a Google Sheet, the copies that waited for one, which are closed:
`tests/test_sql_sheet_copies.py`); more than twenty thousand stored answers are the same before and after, asked by
either website; an upgrade killed before its end leaves everything as it was.

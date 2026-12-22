# Genuine Astrologer: the website

This folder holds the website's code (Astro 7, server mode, on Vercel). The project folder is the folder two levels up, the one that holds the planning folder. Every location below starts from the project folder.

## Open, check and publish
1. Open Ubuntu from the Windows Start menu.
2. Go to this folder: `cd` into the project folder, then into `0005-website/00000-source-code`.
3. Install the packages once: `npm ci`.
4. Check the code:
   - `npm test`: unit tests, with coverage gates at 90 %;
   - `npx astro check`: type checks.
5. See the site while working: `CHOKIDAR_USEPOLLING=true npx astro dev --port 4371 --host 127.0.0.1 --ignore-lock`, then open http://127.0.0.1:4371/.
   - On the D: drive it takes about a minute to start, and file changes are only seen with polling on.
   - Add `?off=reviews,whatsapp` (or any switch names) to an address to preview parts switched off; this works only here, never on the live site.
6. Publish: commit the work, then run the `publish-live-website.sh` command with this website's number (010) and one plain sentence on what changed. It first only shows what would change on https://genuine-astrologer.vercel.app; adding `--go` publishes. It copies the last commit into the website's public repository, from which Vercel builds the live site.

## Where things are
- `appointment-settings/`: booking 2.0's settings for this website (`project.json`, `business-settings.json`, `provider-profiles.json`, `hosting-files.json`, `monitor.json`). The switches, fees, contact details, hours and reviews are changed in the control room and reach the pages through the public read (`src/lib/settings-source.ts`); `src/data/site-content.json` holds the few words the booking system does not keep (the city, the office lines, the WhatsApp texts).
- `appointment-system/` and `api/`: booking 2.0 itself and its three entry files, as its installer wrote them; never edited by hand.
- `src/lib/`: the settings check (`settings-source.ts`), the join of settings and words (`site-join.ts`), the switch wording (`switches.ts`), request handling (`request.ts`, `query.ts`).
- `src/content/`: the words of the six readings and the questions.
- `src/pages/`, `src/components/`, `src/layouts/`: the pages.
- `public/`: styles, scripts and pictures, served as they are. `public/board/` is copied in from the direction board before every run (where `../outside-the-website.json` names it) and never kept in Git; the website's public copy has no board.
- `scripts/`: `copy-board.mjs` and the private-file guard `check-output.mjs`.
- Build notes: `0005-website/build-notes.md`.

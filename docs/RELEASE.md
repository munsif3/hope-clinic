# Verification and deployment

## Latest release

21 September 2026: durable unfinished consultations and separate dispensing were deployed successfully to https://hope-clinic.web.app/ with the matching Firestore rules and indexes. Final verification passed lint, 20 unit/render tests, 28 emulator integration tests, and two consecutive Playwright journeys with one worker and no retries. The production build and preview checks passed. Firestore rules compiled cleanly, and the final signed-out live check passed protected routing, login, phone layout, service-worker/cache policy, and exact JavaScript equality with the verified build. No production patient records were accessed by verification.

The release is preserved locally by `6022330` (feature) and `d1c6290` (rules warning fix). Existing visits were not migrated or rewritten. New drafts are separate from completed visits; new dispensing records and their immutable operations are separate from clinical treatment. Corrections apply only the stock difference and reversals return recorded quantities.

Previous release: 16 September 2026, clinic workflow and repeatable release automation.

## Repeatable commands

Run from the repository root using Node 22+, installed dependencies, Google Chrome, and Java for the Firebase emulators. Firebase CLI must be signed in to the intended deployment project. On Windows, use `npm.cmd`.

```powershell
npm.cmd run verify
npm.cmd run deploy
```

`verify` runs lint, 20 unit/render checks, 28 Firestore integration checks, and the full Playwright consultation journey twice with one worker and no automatic retries. It then validates the production Firebase project, builds the app, and checks the production preview, including its service worker and protected routes. It uses local Auth/Firestore emulators on ports 9099/8080, starting them when neither is running. The browser server uses port 15179; the production preview uses 15180. Existing emulators should be running this repository's `firebase.emulator.json` configuration and current rules.

All clinical test records are synthetic and local. The browser journey blocks requests outside localhost and exercises registration, appointment rescheduling, arrival, authenticated Save unfinished/Resume after clearing tab recovery, reviewed clinical completion, separate dispensing, print privacy, account persistence, phone lookup, and sign-out protection. Repeated runs create independent records. Tests do not read or write real patients.

The verification receipt is `.local-test/verified-release.json`; browser results are `.local-test/playwright-results.json`. Failure screenshots/traces are under `.local-test/playwright-artifacts`. These local artifacts are ignored by Git.

`deploy` requires a verification receipt less than 24 hours old whose source, configuration, tests, scripts, and build hashes still match. It deploys Firestore rules, indexes, and Hosting together. The Hosting predeploy hook also checks the receipt. It does not rebuild or deploy Functions. After release, an automated, signed-out production smoke check verifies the protected-route redirect, login screen, phone layout, service-worker cache headers, and that the live JavaScript exactly matches the tested build.

To investigate a browser failure while emulators are running:

```powershell
npm.cmd run test:browser -- --repeat-each=1
```

This targeted command does not grant a deployment receipt. Run `verify` after a fix. To repeat only the signed-out live check:

```powershell
node scripts/production-smoke.mjs live
```

## PWA updates

New releases offer an explicit update prompt. Use Save unfinished in every consultation tab before applying an update. Users upgrading from the old service worker may need to close all clinic tabs/the installed app and reopen after saving. Local tab recovery is not a durable backup; authenticated unfinished consultations are supported continuation records, not a substitute for clinic backup.

Service-worker and manifest responses must not use the one-year asset cache policy. The worker does not cache Firestore network responses and removes the previous `firestore-cache`. Firestore uses memory-only local cache; Firebase Auth retains the approved account until explicit sign-out.

## Release boundaries

Authenticated workflows are exercised against local emulators. The production smoke check stays signed out. This release does not migrate or rewrite existing clinical records. Browser verification uses desktop Chrome plus a phone-sized viewport, not the clinic's physical phone or printer. A production backup restore rehearsal has not been recorded, so backup readiness is not claimed. Existing bundle-size and Browserslist-age warnings remain non-blocking.

If a release needs rollback, use Firebase Hosting release history for the previous site version and restore the matching Firestore rules version separately. Hosting rollback alone does not roll back rules or indexes. Do not delete production data to roll back the UI.

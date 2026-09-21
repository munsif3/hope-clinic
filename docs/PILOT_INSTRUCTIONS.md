# Supported single-doctor pilot

The 16 September 2026 release is preserved in commit `a8bb6c7`. Unfinished consultations and dispensing are now separate workflows; see [implementation details](IMPLEMENTATION_04.md) and [release verification](RELEASE.md).

## Three checks still required before calling the pilot ready

1. Confirm the doctor's approved login opens the Doctor's Portal and displays her correct clinical name. Assistants may save unfinished work but cannot complete clinical visits or record stock dispensing.
2. On the actual clinic laptop, phone and printer, rehearse a 30-minute and a 60-minute fictional appointment, interruption/resume, patient lookup, sign-out, update prompt, and short/multipage print. Browser automation is not an actual-device acceptance test.
3. Agree the production backup owner, retention and recovery target, then restore a backup into an isolated recovery project and reconcile representative counts and records. No production restore rehearsal has been recorded, so backup readiness is not claimed.

## First-session guide

1. Sign in on the clinic laptop and verify the doctor's name. Open only today's actual clinic-hour blocks.
2. Find the patient by phone, confirm the secondary identity details, then start the booked appointment or walk-in.
3. If interrupted, choose **Save unfinished**. Resume from **Today** or **Visits**; do not treat a draft as a completed record.
4. Review medicine, dose, frequency, duration, directions and planned quantity, then choose **Review & finish**. This saves clinical care and completes the appointment without changing stock.
5. If the clinic supplied medicine, open **Record dispensing**, verify actual quantities and stock items, and submit. Use a correction for changed quantities or a reversal to return the previously recorded quantities to stock.
6. Preview the patient printout, then print. At session end, review unfinished consultations and pending dispensing statuses before signing out.

Start with 2–3 supported sessions, no historical back-entry and no real records in the local demo. Review friction after the first session and after two weeks.

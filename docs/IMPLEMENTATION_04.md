# Durable unfinished consultations and separate dispensing

21 September 2026.

## Storage and workflow

- `visitDrafts/{draftId}` stores authenticated unfinished work separately from `visits`. It retains the target visit, patient, appointment, follow-up, base visit revision, draft revision and updater identity. It may be incomplete.
- **Save unfinished** never creates a visit, changes inventory, completes an appointment or closes a follow-up. Draft revisions reject stale writers. The same draft ID follows an appointment across tabs/devices and is deleted atomically when clinical completion succeeds.
- Completed visits keep stable IDs and now carry `clinicalRevision: 1+` and `dispensingWorkflowVersion: 1`. Clinical completion requires a named doctor account. A duplicate or stale completion fails without partial writes.
- `dispensings/{visitId}` is the current actual-dispensing summary. `dispensingOperations/{operationId}` is an immutable operation ledger. Clinical saving never reads or changes stock.
- A dispensing operation checks current stock in a transaction and applies only the difference between the previous and next actual quantities. The client retains an operation ID across an uncertain retry, so a committed operation replays without changing stock again.

## Corrections and reversals

- A **correction** replaces the recorded actual quantities and/or stock links. The transaction restores old quantities and deducts new quantities as one atomic difference.
- A **reversal** replaces the actual items with an empty list and returns all previously recorded quantities to stock. The reversal remains in the immutable operation ledger.
- A clinical edit increments the clinical revision. If a dispensing summary refers to an earlier revision, the patient record displays **Review required** until a reviewed dispensing correction or reversal records the current revision.
- Missing inventory links and insufficient stock are explicit failures. They never become a successful or silent dispensing. The clinical visit remains available regardless of an inventory discrepancy.

## Compatibility and privacy

- Existing visits are not rewritten. Records without the new workflow marker display **Legacy record · dispensing not recorded separately** until someone explicitly records dispensing.
- During the update cutover, a named doctor using the prior client can still create a legacy-compatible visit. The prior client cannot overwrite a visit already governed by the new clinical revision. All clinic tabs should still reload before new work.
- Firebase Auth retains the signed-in account using its browser default until explicit sign-out. Firestore uses memory-only cache, so clinical query results are not deliberately persisted in browser storage. Local tab recovery remains a short-lived fallback and is cleared on sign-out; the supported continuation path is the authenticated server draft.
- Draft, dispensing and operation collections require approved clinic access. Clinical completion and dispensing require the doctor role; operation ledger records cannot be updated or deleted.

## Verification scope

Synthetic local tests cover incomplete draft saves, patient/appointment identity, stale draft conflicts, duplicate completion, assistant restrictions, clinical saves with inaccurate stock, missing-stock-link and insufficient-stock failures, retry idempotency, concurrent dispensing corrections, reversal, legacy display and signed-out protection. The Playwright consultation journey runs twice with one worker and no automatic retry.

Physical phone/printer acceptance and a production backup restore rehearsal remain operational pilot gates. No production patient records are used for verification.

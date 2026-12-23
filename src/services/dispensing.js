import { collection, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { normalizedDispensingItems } from '../utils/dispensing.js';
import { stockChanges, visitRevision } from '../utils/visits.js';

export class DispensingError extends Error {}

export function newDispensingOperationId(db) {
    return doc(collection(db, 'dispensingOperations')).id;
}

function fingerprint(visitId, items) {
    return visitRevision({ visitId, items });
}

export async function recordDispensing(db, {
    visitId, expectedRevision = null, operationId, items, reviewed, user,
}) {
    if (user?.role !== 'doctor' || !user.uid) throw new DispensingError('A doctor account is required to record or correct dispensing.');
    if (!user.name?.trim()) throw new DispensingError('Add the doctor name to this account before recording dispensing.');
    if (!visitId || visitId.includes('/') || !operationId || operationId.includes('/')) throw new DispensingError('This dispensing action has an invalid identity.');
    if (!reviewed) throw new DispensingError('Review the patient, directions, stock item, and actual quantities before recording dispensing.');
    const nextItems = normalizedDispensingItems(items);
    for (const item of nextItems) {
        if (!item.medicineName) throw new DispensingError('Every dispensed item must identify the medicine.');
        if (!item.inventoryId) throw new DispensingError(`Link ${item.medicineName} to an inventory item before recording a dispensed quantity.`);
    }
    const operationFingerprint = fingerprint(visitId, nextItems);
    const visitRef = doc(db, 'visits', visitId);
    const dispensingRef = doc(db, 'dispensings', visitId);
    const operationRef = doc(db, 'dispensingOperations', operationId);

    return runTransaction(db, async transaction => {
        const operationSnapshot = await transaction.get(operationRef);
        if (operationSnapshot.exists()) {
            const operation = operationSnapshot.data();
            if (operation.visitId !== visitId || operation.fingerprint !== operationFingerprint) {
                throw new DispensingError('This retry identity belongs to a different dispensing change. Reload the record before continuing.');
            }
            return { visitId, revision: operation.nextRevision, status: operation.status, replayed: true };
        }

        const [visitSnapshot, dispensingSnapshot] = await Promise.all([
            transaction.get(visitRef), transaction.get(dispensingRef),
        ]);
        if (!visitSnapshot.exists()) throw new DispensingError('The visit no longer exists. No stock was changed.');
        const visit = visitSnapshot.data();
        const previous = dispensingSnapshot.exists() ? dispensingSnapshot.data() : null;
        if (previous ? previous.revision !== expectedRevision : expectedRevision !== null) {
            throw new DispensingError('Dispensing changed in another tab or device. No stock was changed; reload before applying a correction.');
        }
        if (previous && (previous.visitId !== visitId || previous.patientId !== visit.patientId)) {
            throw new DispensingError('The dispensing record does not match this patient. No stock was changed.');
        }
        const previousItems = normalizedDispensingItems(previous?.items || []);
        const deltas = stockChanges(previousItems, nextItems);
        const stockSnapshots = [];
        for (const [inventoryId, delta] of deltas) {
            const ref = doc(db, 'inventory', inventoryId);
            const snapshot = await transaction.get(ref);
            stockSnapshots.push({ ref, snapshot, delta });
        }
        const stockUpdates = stockSnapshots.map(({ ref, snapshot, delta }) => {
            if (!snapshot.exists()) throw new DispensingError('A selected inventory item no longer exists. No stock was changed.');
            const stock = Number(snapshot.data().stock) + delta;
            if (!Number.isFinite(stock) || stock < 0) throw new DispensingError('There is not enough recorded stock for this dispensing. Reconcile inventory or correct the quantity; no stock was changed.');
            return { ref, stock, delta };
        });

        const revision = (previous?.revision ?? -1) + 1;
        const status = nextItems.length ? 'dispensed' : previousItems.length ? 'reversed' : 'not_dispensed';
        const operationType = !previous ? 'record' : !nextItems.length && previousItems.length ? 'reversal' : 'correction';
        const summary = {
            visitId, patientId: visit.patientId, clinicalRevision: Number(visit.clinicalRevision || 0),
            items: nextItems, status, revision, lastOperationId: operationId,
            updatedAt: serverTimestamp(), updatedBy: user.uid, updatedByName: user.name,
        };
        if (!previous) {
            summary.createdAt = serverTimestamp();
            summary.createdBy = user.uid;
        }
        transaction.set(dispensingRef, summary, { merge: Boolean(previous) });
        for (const { ref, stock } of stockUpdates) transaction.update(ref, { stock, updatedAt: serverTimestamp() });
        transaction.set(operationRef, {
            visitId, patientId: visit.patientId, fingerprint: operationFingerprint,
            type: operationType, status, previousRevision: previous?.revision ?? null, nextRevision: revision,
            previousItems, nextItems, stockChanges: stockUpdates.map(({ ref, delta }) => ({ inventoryId: ref.id, delta })),
            clinicalRevision: Number(visit.clinicalRevision || 0), reviewed: true,
            createdAt: serverTimestamp(), createdBy: user.uid, createdByName: user.name,
        });
        return { visitId, revision, status, replayed: false };
    });
}

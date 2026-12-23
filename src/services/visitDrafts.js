import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { newVisit, visitRevision } from '../utils/visits.js';

export class VisitDraftError extends Error {}

export function editDraftId(visitId) {
    return `edit.${visitId}`;
}

function validId(value) {
    return typeof value === 'string' && value.length > 0 && !value.includes('/');
}

function draftForm(form) {
    const defaults = newVisit();
    return Object.fromEntries(Object.keys(defaults).map(key => [key, form?.[key] ?? defaults[key]]));
}

function validateDraft({ draftId, visitId, mode, form, appointmentId, user }) {
    if (!user?.uid || !['doctor', 'assistant'].includes(user.role)) throw new VisitDraftError('Sign in with an approved clinic account before saving unfinished work.');
    if (!validId(draftId) || !validId(visitId)) throw new VisitDraftError('This unfinished consultation has an invalid identity. Start it again from the patient record.');
    if (!['new', 'edit'].includes(mode)) throw new VisitDraftError('This unfinished consultation has an invalid mode.');
    if (!form?.patientId || !validId(form.patientId)) throw new VisitDraftError('Select a patient before saving unfinished work.');
    if (appointmentId && !validId(appointmentId)) throw new VisitDraftError('The linked appointment is invalid. Return to Today and reopen it.');
    if (!Array.isArray(form.prescriptions) || !Array.isArray(form.investigations)) throw new VisitDraftError('The treatment format cannot be saved safely.');
}

export async function loadVisitDraft(db, draftId) {
    if (!validId(draftId)) return null;
    const snapshot = await getDocFromServer(doc(db, 'visitDrafts', draftId));
    return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function saveVisitDraft(db, {
    draftId, visitId, mode, expectedRevision = null, baseVisitRevision = null,
    form, appointmentId = '', triggeringFollowupId = '', user,
}) {
    validateDraft({ draftId, visitId, mode, form, appointmentId, user });
    const draftRef = doc(db, 'visitDrafts', draftId);
    const visitRef = doc(db, 'visits', visitId);
    const patientRef = doc(db, 'patients', form.patientId);
    const appointmentRef = appointmentId ? doc(db, 'appointments', appointmentId) : null;

    return runTransaction(db, async transaction => {
        const [draftSnapshot, visitSnapshot, patientSnapshot, appointmentSnapshot] = await Promise.all([
            transaction.get(draftRef), transaction.get(visitRef), transaction.get(patientRef),
            appointmentRef ? transaction.get(appointmentRef) : Promise.resolve(null),
        ]);
        if (!patientSnapshot.exists()) throw new VisitDraftError('The selected patient no longer exists. Your entries remain in this tab.');
        if (mode === 'new' && visitSnapshot.exists()) throw new VisitDraftError('This consultation has already been completed. Open the patient history instead of saving another draft.');
        if (mode === 'edit') {
            if (!visitSnapshot.exists()) throw new VisitDraftError('The visit being edited no longer exists.');
            if (visitRevision(visitSnapshot.data()) !== baseVisitRevision) throw new VisitDraftError('The visit changed after this edit began. Your entries remain in this tab; reopen the latest record before continuing.');
        }
        if (appointmentRef) {
            const appointment = appointmentSnapshot?.data();
            if (!appointment || appointment.visitId !== visitId || appointment.patientId !== form.patientId || appointment.status !== 'in_progress') {
                throw new VisitDraftError('The appointment changed or belongs to another encounter. Return to Today and reopen it.');
            }
        }

        const previous = draftSnapshot.exists() ? draftSnapshot.data() : null;
        if (previous) {
            if (previous.revision !== expectedRevision) throw new VisitDraftError('This unfinished consultation was changed in another tab or device. Your entries remain here; load the saved version before applying changes.');
            if (previous.visitId !== visitId || previous.mode !== mode || previous.patientId !== form.patientId ||
                (previous.appointmentId || '') !== appointmentId) {
                throw new VisitDraftError('The saved draft identity does not match this patient or appointment. Nothing was overwritten.');
            }
        } else if (expectedRevision !== null) {
            throw new VisitDraftError('This unfinished consultation was removed elsewhere. Your entries remain in this tab.');
        }

        const revision = (previous?.revision ?? -1) + 1;
        const data = {
            visitId, mode, patientId: form.patientId, appointmentId,
            triggeringFollowupId, baseVisitRevision, form: draftForm(form), revision,
            updatedAt: serverTimestamp(), updatedBy: user.uid, updatedByName: user.name || '',
        };
        if (!previous) {
            data.createdAt = serverTimestamp();
            data.createdBy = user.uid;
        }
        transaction.set(draftRef, data, { merge: Boolean(previous) });
        return { draftId, revision };
    });
}

export async function discardVisitDraft(db, { draftId, expectedRevision, user }) {
    if (!user?.uid || !validId(draftId)) throw new VisitDraftError('This unfinished consultation cannot be removed safely.');
    const draftRef = doc(db, 'visitDrafts', draftId);
    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(draftRef);
        if (!snapshot.exists()) return false;
        if (snapshot.data().revision !== expectedRevision) throw new VisitDraftError('This unfinished consultation changed elsewhere. Reload before discarding it.');
        transaction.delete(draftRef);
        return true;
    });
}

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, doc, getDoc, terminate } from 'firebase/firestore';
import { saveVisit } from '../src/services/saveVisit.js';
import { discardVisitDraft, loadVisitDraft, saveVisitDraft } from '../src/services/visitDrafts.js';
import { bookAppointment, changeAppointmentStatus, saveSession } from '../src/services/scheduling.js';
import { newVisit } from '../src/utils/visits.js';

const project = 'demo-hope-clinic';
const runId = Date.now();
const fixture = name => `draft-suite-${runId}-${name}`;
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
    throw new Error('These tests require the local demo emulators. Production connections are forbidden.');
}
const root = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/`;
const apps = [];
const databases = [];
let doctor, assistant, stranger;

function fields(data) {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key,
        typeof value === 'number' ? { integerValue: String(value) } : { stringValue: value }]));
}
async function seed(path, data) {
    const response = await fetch(root + path, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: fields(data) }) });
    assert.equal(response.ok, true, 'Emulator fixture seeding failed');
}
async function account(role) {
    const app = initializeApp({ projectId: project, apiKey: 'demo-key', authDomain: 'localhost' }, `${role}-draft-${runId}`);
    apps.push(app);
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const db = initializeFirestore(app, {});
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    databases.push(db);
    const credential = await createUserWithEmailAndPassword(auth, `${role}-draft-${runId}@example.test`, 'Synthetic-test-password-123');
    if (role !== 'stranger') await seed(`users/${credential.user.uid}`, { role, name: `Fixture ${role}` });
    return { db, user: { uid: credential.user.uid, role, name: `Fixture ${role}` } };
}
function form(patientId, overrides = {}) {
    return { ...newVisit(patientId), date: '2040-01-01', time: '10:30', ...overrides };
}

before(async () => {
    doctor = await account('doctor');
    assistant = await account('assistant');
    stranger = await account('stranger');
    await seed(`patients/${fixture('patient')}`, { name: 'Synthetic Draft Patient', contact: '0000000000' });
    await seed(`patients/${fixture('other-patient')}`, { name: 'Synthetic Other Patient', contact: '0000000001' });
    await seed(`inventory/${fixture('stock')}`, { name: 'Synthetic Draft Medicine', stock: 5, unit: 'pcs' });
    await saveSession(doctor.db, { id: fixture('session'), date: '2040-01-01', startMinute: 600, endMinute: 720 });
    await bookAppointment(assistant.db, {
        id: fixture('appointment'), visitId: fixture('visit'), patientId: fixture('patient'), sessionId: fixture('session'),
        date: '2040-01-01', startMinute: 630, duration: 30,
    });
    await changeAppointmentStatus(assistant.db, { id: fixture('appointment'), expectedRevision: 0, status: 'in_progress' });
});
after(async () => {
    await Promise.all(databases.map(terminate));
    await Promise.all(apps.map(deleteApp));
});

test('saving unfinished work preserves identity without creating a visit, completing an appointment, or changing stock', async () => {
    const unfinished = form(fixture('patient'), {
        diagnosis: '',
        notes: 'Synthetic unfinished note',
        prescriptions: [{ name: 'Synthetic Draft Medicine', inventoryId: fixture('stock'), quantity: 50 }],
    });
    const saved = await saveVisitDraft(assistant.db, {
        draftId: fixture('visit'), visitId: fixture('visit'), mode: 'new', form: unfinished,
        appointmentId: fixture('appointment'), user: assistant.user,
    });
    assert.equal(saved.revision, 0);
    const draft = await loadVisitDraft(doctor.db, fixture('visit'));
    assert.equal(draft.patientId, fixture('patient'));
    assert.equal(draft.appointmentId, fixture('appointment'));
    assert.equal(draft.form.notes, 'Synthetic unfinished note');
    assert.equal((await getDoc(doc(doctor.db, 'visits', fixture('visit')))).exists(), false);
    assert.equal((await getDoc(doc(doctor.db, 'appointments', fixture('appointment')))).data().status, 'in_progress');
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5);
    await assert.rejects(getDoc(doc(stranger.db, 'visitDrafts', fixture('visit'))), { code: 'permission-denied' });
});

test('an unscheduled draft can be saved and explicitly discarded without touching records', async () => {
    const draftId = fixture('unscheduled');
    const saved = await saveVisitDraft(doctor.db, {
        draftId, visitId: draftId, mode: 'new', form: form(fixture('patient'), { notes: 'Synthetic unscheduled note' }), user: doctor.user,
    });
    assert.equal((await loadVisitDraft(doctor.db, draftId)).appointmentId, '');
    assert.equal(await discardVisitDraft(doctor.db, { draftId, expectedRevision: saved.revision, user: doctor.user }), true);
    assert.equal((await getDoc(doc(doctor.db, 'visitDrafts', draftId))).exists(), false);
    assert.equal((await getDoc(doc(doctor.db, 'visits', draftId))).exists(), false);
});

test('a stale draft editor cannot overwrite a concurrent save', async () => {
    const current = await loadVisitDraft(doctor.db, fixture('visit'));
    const outcomes = await Promise.allSettled(['Doctor version', 'Assistant version'].map((notes, index) => saveVisitDraft(index ? assistant.db : doctor.db, {
        draftId: fixture('visit'), visitId: fixture('visit'), mode: 'new', expectedRevision: current.revision,
        form: { ...current.form, notes }, appointmentId: fixture('appointment'), user: index ? assistant.user : doctor.user,
    })));
    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await loadVisitDraft(doctor.db, fixture('visit'))).revision, 1);
});

test('draft identity mismatch is rejected and doctor completion deletes the draft exactly once', async () => {
    const current = await loadVisitDraft(doctor.db, fixture('visit'));
    await assert.rejects(saveVisitDraft(doctor.db, {
        draftId: fixture('visit'), visitId: fixture('visit'), mode: 'new', expectedRevision: current.revision,
        form: form(fixture('other-patient')), appointmentId: fixture('appointment'), user: doctor.user,
    }), /appointment changed|identity/i);

    const completedForm = {
        ...current.form, diagnosis: 'Synthetic completed assessment',
        prescriptions: [{
            name: 'Synthetic Draft Medicine', inventoryId: fixture('stock'), quantity: 50,
            dosage: 'Fixture dose', frequency: 'Fixture frequency', duration: 'Fixture duration', notes: 'Fixture directions',
        }],
    };
    await saveVisit(doctor.db, {
        visitId: fixture('visit'), isNew: true, form: completedForm, appointmentId: fixture('appointment'),
        draftId: fixture('visit'), expectedDraftRevision: current.revision, user: doctor.user,
    });
    assert.equal((await getDoc(doc(doctor.db, 'visitDrafts', fixture('visit')))).exists(), false);
    assert.equal((await getDoc(doc(doctor.db, 'appointments', fixture('appointment')))).data().status, 'completed');
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5);
    await assert.rejects(saveVisit(doctor.db, {
        visitId: fixture('visit'), isNew: true, form: completedForm, appointmentId: fixture('appointment'),
        draftId: fixture('visit'), expectedDraftRevision: current.revision, user: doctor.user,
    }), /already been saved/);
});

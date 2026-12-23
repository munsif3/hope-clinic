import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, doc, getDoc, terminate } from 'firebase/firestore';
import { recordDispensing } from '../src/services/dispensing.js';
import { saveVisit } from '../src/services/saveVisit.js';
import { newVisit } from '../src/utils/visits.js';

const project = 'demo-hope-clinic';
const runId = Date.now();
const fixture = name => `dispensing-suite-${runId}-${name}`;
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
    const app = initializeApp({ projectId: project, apiKey: 'demo-key', authDomain: 'localhost' }, `${role}-dispensing-${runId}`);
    apps.push(app);
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const db = initializeFirestore(app, {});
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    databases.push(db);
    const credential = await createUserWithEmailAndPassword(auth, `${role}-dispensing-${runId}@example.test`, 'Synthetic-test-password-123');
    if (role !== 'stranger') await seed(`users/${credential.user.uid}`, { role, name: `Fixture ${role}` });
    return { db, user: { uid: credential.user.uid, role, name: `Fixture ${role}` } };
}
function item(quantity) {
    return {
        prescriptionIndex: 0, medicineName: 'Synthetic Dispensing Medicine', inventoryId: fixture('stock'), quantity,
    };
}

before(async () => {
    doctor = await account('doctor');
    assistant = await account('assistant');
    stranger = await account('stranger');
    await seed(`patients/${fixture('patient')}`, { name: 'Synthetic Dispensing Patient', contact: '0000000000' });
    await seed(`inventory/${fixture('stock')}`, { name: 'Synthetic Dispensing Medicine', stock: 5, unit: 'pcs' });
    await saveVisit(doctor.db, {
        visitId: fixture('visit'), isNew: true, user: doctor.user,
        form: {
            ...newVisit(fixture('patient')), date: '2026-09-21', time: '17:30', diagnosis: 'Synthetic dispensing assessment',
            prescriptions: [{
                name: 'Synthetic Dispensing Medicine', inventoryId: fixture('stock'), quantity: 50,
                dosage: 'Fixture dose', frequency: 'Fixture frequency', duration: 'Fixture duration', notes: 'Fixture directions',
            }],
        },
    });
});
after(async () => {
    await Promise.all(databases.map(terminate));
    await Promise.all(apps.map(deleteApp));
});

test('clinical treatment can exceed recorded stock while a failed dispensing changes nothing', async () => {
    assert.equal((await getDoc(doc(doctor.db, 'visits', fixture('visit')))).exists(), true);
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5);
    await assert.rejects(recordDispensing(doctor.db, {
        visitId: fixture('visit'), operationId: fixture('too-much'), items: [item(50)], reviewed: true, user: doctor.user,
    }), /not enough recorded stock/);
    await assert.rejects(recordDispensing(doctor.db, {
        visitId: fixture('visit'), operationId: fixture('unlinked'), items: [{ ...item(1), inventoryId: '' }], reviewed: true, user: doctor.user,
    }), /Link .* inventory item/);
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5);
    assert.equal((await getDoc(doc(doctor.db, 'dispensings', fixture('visit')))).exists(), false);
});

test('a retry with the same operation identity applies stock exactly once', async () => {
    const request = {
        visitId: fixture('visit'), operationId: fixture('record-three'), items: [item(3)], reviewed: true, user: doctor.user,
    };
    const first = await recordDispensing(doctor.db, request);
    const retry = await recordDispensing(doctor.db, request);
    assert.equal(first.replayed, false);
    assert.equal(retry.replayed, true);
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 2);
    assert.equal((await getDoc(doc(doctor.db, 'dispensings', fixture('visit')))).data().revision, 0);
    await assert.rejects(recordDispensing(assistant.db, {
        visitId: fixture('visit'), expectedRevision: 0, operationId: fixture('assistant'), items: [item(2)], reviewed: true, user: assistant.user,
    }), /doctor account/);
    await assert.rejects(getDoc(doc(stranger.db, 'dispensings', fixture('visit'))), { code: 'permission-denied' });
});

test('concurrent corrections have one winner and apply only the stock difference', async () => {
    const outcomes = await Promise.allSettled([4, 1].map(quantity => recordDispensing(doctor.db, {
        visitId: fixture('visit'), expectedRevision: 0, operationId: fixture('correction-' + quantity),
        items: [item(quantity)], reviewed: true, user: doctor.user,
    })));
    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
    const dispensing = (await getDoc(doc(doctor.db, 'dispensings', fixture('visit')))).data();
    assert.equal(dispensing.revision, 1);
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5 - dispensing.items[0].quantity);
});

test('a reviewed reversal restores stock once and its retry is idempotent', async () => {
    const current = (await getDoc(doc(doctor.db, 'dispensings', fixture('visit')))).data();
    const request = {
        visitId: fixture('visit'), expectedRevision: current.revision, operationId: fixture('reversal'),
        items: [], reviewed: true, user: doctor.user,
    };
    const first = await recordDispensing(doctor.db, request);
    const retry = await recordDispensing(doctor.db, request);
    assert.equal(first.status, 'reversed');
    assert.equal(retry.replayed, true);
    assert.equal((await getDoc(doc(doctor.db, 'inventory', fixture('stock')))).data().stock, 5);
    const final = (await getDoc(doc(doctor.db, 'dispensings', fixture('visit')))).data();
    assert.equal(final.status, 'reversed');
    assert.deepEqual(final.items, []);
    assert.equal((await getDoc(doc(doctor.db, 'dispensingOperations', fixture('reversal')))).data().type, 'reversal');
});

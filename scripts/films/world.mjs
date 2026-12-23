// A believable, entirely fictional clinic for the films. Records are written
// through the app's own services wherever time rules allow, so every document
// has the same shape the real clinic produces. Emulator-only.
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, doc, collection, setDoc, terminate } from 'firebase/firestore';
import { savePatient } from '../../src/services/savePatient.js';
import { saveVisit } from '../../src/services/saveVisit.js';
import { saveVisitDraft } from '../../src/services/visitDrafts.js';
import { recordDispensing, newDispensingOperationId } from '../../src/services/dispensing.js';
import { saveSession } from '../../src/services/scheduling.js';
import { clinicDate } from '../../src/utils/scheduling.js';

// Local emulator test account for the films only (never a real credential).
export const FILM_DOCTOR = { email: 'films.doctor@hope-clinic.test', password: 'Films-emulator-only-2026', name: 'Anjali Wijesinghe (demo)' };
const PROJECT = 'demo-hope-clinic';
const REST = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;

export function addDays(date, days) {
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString().slice(0, 10);
}

function value(v) {
    if (v === null) return { nullValue: null };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
    if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    return { stringValue: String(v) };
}

async function rest(path, data, mask) {
    const query = mask ? '?' + mask.map(field => `updateMask.fieldPaths=${field}`).join('&') : '';
    const response = await fetch(`${REST}/${path}${query}`, {
        method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])) }),
    });
    if (!response.ok) throw new Error(`Film world setup failed at ${path.split('/')[0]} (${response.status})`);
}

const entry = (name, notes = '') => ({ name, notes, date: '2026-01-15T09:00:00.000Z' });

const PATIENTS = {
    'p-malini': { name: 'Malini Jayasuriya', age: 62, gender: 'Female', contact: '0770000214', address: '14 Demo Lane, Dehiwala',
        allergies: [entry('Penicillin', 'Rash and facial swelling (2019)')],
        medicalHistory: [entry('Type 2 diabetes', 'Diagnosed 2016'), entry('Hypertension', 'Diagnosed 2018')],
        ongoingMedications: [entry('Metformin 500 mg', 'Twice daily'), entry('Amlodipine 5 mg', 'Once daily')],
        familyHistory: [entry('Father', 'Ischaemic heart disease')] },
    'p-ruwan': { name: 'Ruwan Fernando', age: 45, gender: 'Male', contact: '0771000388', medicalHistory: [entry('Gastritis', 'Recurrent, 2024')] },
    'p-kavindi': { name: 'Kavindi Perera', age: 34, gender: 'Female', contact: '0712000451' },
    'p-nuwan': { name: 'Nuwan Perera', age: 37, gender: 'Male', contact: '0712000451' },
    'p-ayesha': { name: 'Ayesha Rahman', age: 7, gender: 'Female', contact: '0763000129', allergies: [entry('Peanuts', 'Hives within minutes')] },
    'p-priyanka': { name: 'Priyanka de Silva', age: 29, gender: 'Female', contact: '0754000670', medicalHistory: [entry('Asthma', 'Since childhood')] },
    'p-dinesh': { name: 'Dinesh Wickramasinghe', age: 51, gender: 'Male', contact: '0785000932' },
    'p-thilini': { name: 'Thilini Gunasekara', age: 41, gender: 'Female', contact: '0701000517' },
    'p-sunil': { name: 'Sunil Bandara', age: 68, gender: 'Male', contact: '0719000804', medicalHistory: [entry('Hypertension')] },
    'p-farah': { name: 'Farah Ismail', age: 26, gender: 'Female', contact: '0776000345', allergies: [entry('Sulfonamides', 'Itchy rash')] },
};

const INVENTORY = {
    'inv-paracetamol': { name: 'Paracetamol 500 mg', stock: 480, unit: 'tablets', cost: 2, sellingPrice: 5, supplier: 'Coastal Medical Supplies', lowStockThreshold: 50, expiry: 320 },
    'inv-amoxicillin': { name: 'Amoxicillin 500 mg', stock: 18, unit: 'capsules', cost: 9, sellingPrice: 18, supplier: 'Island Pharma Distributors', lowStockThreshold: 30, expiry: 210 },
    'inv-metformin': { name: 'Metformin 500 mg', stock: 260, unit: 'tablets', cost: 3, sellingPrice: 7, supplier: 'Island Pharma Distributors', lowStockThreshold: 60, expiry: 400 },
    'inv-amlodipine': { name: 'Amlodipine 5 mg', stock: 190, unit: 'tablets', cost: 4, sellingPrice: 9, supplier: 'Coastal Medical Supplies', lowStockThreshold: 40, expiry: 380 },
    'inv-losartan': { name: 'Losartan 50 mg', stock: 120, unit: 'tablets', cost: 6, sellingPrice: 12, supplier: 'Coastal Medical Supplies', lowStockThreshold: 30, expiry: 260 },
    'inv-salbutamol': { name: 'Salbutamol inhaler 100 mcg', stock: 3, unit: 'inhalers', cost: 620, sellingPrice: 850, supplier: 'Island Pharma Distributors', lowStockThreshold: 5, expiry: 150 },
    'inv-cetirizine': { name: 'Cetirizine 10 mg', stock: 150, unit: 'tablets', cost: 3, sellingPrice: 6, supplier: 'Coastal Medical Supplies', lowStockThreshold: 30, expiry: 290 },
    'inv-omeprazole': { name: 'Omeprazole 20 mg', stock: 96, unit: 'capsules', cost: 5, sellingPrice: 11, supplier: 'Island Pharma Distributors', lowStockThreshold: 28, expiry: 240 },
    'inv-ors': { name: 'Oral rehydration salts', stock: 40, unit: 'sachets', cost: 25, sellingPrice: 45, supplier: 'Coastal Medical Supplies', lowStockThreshold: 10, expiry: 19 },
    'inv-levothyroxine': { name: 'Levothyroxine 50 mcg', stock: 60, unit: 'tablets', cost: 4, sellingPrice: 8, supplier: 'Island Pharma Distributors', lowStockThreshold: 20, expiry: 330 },
};

const rx = (inventoryId, dosage, frequency, duration, notes, quantity) =>
    ({ name: INVENTORY[inventoryId].name, inventoryId, dosage, frequency, duration, notes, quantity });

export async function buildWorld() {
    const today = clinicDate();
    const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' }, 'films-world');
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const db = initializeFirestore(app, {});
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    let credential;
    try { credential = await createUserWithEmailAndPassword(auth, FILM_DOCTOR.email, FILM_DOCTOR.password); }
    catch (error) {
        if (error.code !== 'auth/email-already-in-use') throw error;
        credential = await signInWithEmailAndPassword(auth, FILM_DOCTOR.email, FILM_DOCTOR.password);
    }
    const user = { uid: credential.user.uid, role: 'doctor', name: FILM_DOCTOR.name };
    await rest(`users/${user.uid}`, { role: 'doctor', name: FILM_DOCTOR.name });

    for (const [id, data] of Object.entries(PATIENTS)) {
        await savePatient(db, { patientId: id, isNew: true, form: { medicalHistory: [], familyHistory: [], ongoingMedications: [], allergies: [], address: '', ...data } });
    }
    for (const [id, { expiry, ...data }] of Object.entries(INVENTORY)) {
        await setDoc(doc(db, 'inventory', id), { ...data, expiryDate: addDays(today, expiry) });
    }

    const blank = { complaint: '', notes: '', patientInstructions: '', investigations: [], prescriptions: [], nextVisitDate: '', nextVisitTime: '', consultationFee: 2000, medicineFee: 0 };
    async function visit(id, form, { dispense, appointmentId } = {}) {
        await saveVisit(db, { visitId: id, isNew: true, form: { ...blank, ...form }, appointmentId, user });
        if (dispense) await recordDispensing(db, {
            visitId: id, operationId: newDispensingOperationId(db), reviewed: true, user,
            items: dispense === 'none' ? [] : form.prescriptions.map((item, prescriptionIndex) => ({ prescriptionIndex, medicineName: item.name, inventoryId: item.inventoryId, quantity: item.quantity })),
        });
    }

    await visit('v-malini-1', { patientId: 'p-malini', date: addDays(today, -42), time: '17:20', complaint: 'Routine diabetes and blood pressure review',
        diagnosis: 'Type 2 diabetes and hypertension — stable', notes: 'Home BP readings 130s/80s. Discussed foot care.',
        patientInstructions: 'Continue current medicines. Walk 30 minutes daily.', investigations: ['HbA1c'],
        prescriptions: [rx('inv-metformin', '500 mg', 'Twice daily', '28 days', 'After meals', 56), rx('inv-amlodipine', '5 mg', 'Once daily', '28 days', 'Morning', 28)],
        medicineFee: 448 }, { dispense: true });
    await visit('v-malini-2', { patientId: 'p-malini', date: addDays(today, -14), time: '10:05', complaint: 'Medication refill; occasional dizziness on standing',
        diagnosis: 'Hypertension — mild postural symptoms', notes: 'HbA1c 7.1%. Advised slow rising. Consider BP review in two weeks.',
        patientInstructions: 'Rise slowly from sitting. Keep a home BP diary.',
        prescriptions: [rx('inv-metformin', '500 mg', 'Twice daily', '14 days', 'After meals', 28), rx('inv-amlodipine', '5 mg', 'Once daily', '14 days', 'Morning', 14)],
        medicineFee: 322 }, { dispense: true });
    await visit('v-kavindi', { patientId: 'p-kavindi', date: addDays(today, -10), time: '16:30', complaint: 'Tiredness and weight gain for three months',
        diagnosis: 'Fatigue — thyroid function to be checked', investigations: ['TSH', 'Free T4', 'Full blood count'],
        patientInstructions: 'Complete blood tests before the review.', nextVisitDate: addDays(today, -1), nextVisitTime: '16:00' });
    await rest(`followups/visit-v-kavindi`, { notes: 'Review thyroid results' }, ['notes']);
    await visit('v-ruwan', { patientId: 'p-ruwan', date: addDays(today, -5), time: '18:10', complaint: 'Epigastric burning after meals',
        diagnosis: 'Acute gastritis', patientInstructions: 'Small, regular meals. Avoid spicy food and NSAIDs.',
        prescriptions: [rx('inv-omeprazole', '20 mg', 'Once daily before breakfast', '14 days', 'Swallow whole', 14)], medicineFee: 154 });
    await visit('v-priyanka', { patientId: 'p-priyanka', date: addDays(today, -21), time: '11:40', complaint: 'Night-time cough and wheeze',
        diagnosis: 'Asthma — partly controlled', prescriptions: [rx('inv-salbutamol', '2 puffs', 'When needed', '1 month', 'Use spacer', 1)],
        patientInstructions: 'Use the inhaler with a spacer. Return sooner if breathless at rest.', nextVisitDate: addDays(today, 5), medicineFee: 850 }, { dispense: true });
    await visit('v-sunil', { patientId: 'p-sunil', date: addDays(today, -14), time: '09:30', complaint: 'Blood pressure check',
        diagnosis: 'Hypertension — above target', prescriptions: [rx('inv-losartan', '50 mg', 'Once daily', '14 days', 'Morning', 14)],
        patientInstructions: 'Reduce salt. Bring home readings.', nextVisitDate: today }, { dispense: 'none' });
    await visit('v-nuwan', { patientId: 'p-nuwan', date: addDays(today, -30), time: '19:00', complaint: 'Fever and body aches for two days',
        diagnosis: 'Viral fever', prescriptions: [rx('inv-paracetamol', '1 g', 'Every 6 hours when needed', '3 days', 'Maximum 4 g per day', 12)],
        patientInstructions: 'Rest and plenty of fluids.', medicineFee: 60 }, { dispense: true });
    await visit('v-farah', { patientId: 'p-farah', date: addDays(today, -2), time: '17:45', complaint: 'Sneezing and itchy eyes',
        diagnosis: 'Allergic rhinitis', prescriptions: [rx('inv-cetirizine', '10 mg', 'Once at night', '10 days', 'May cause drowsiness', 10)],
        medicineFee: 60 }, { dispense: true });

    // Today's schedule. The morning session is already open; the afternoon is
    // opened on camera. Appointments are written directly so the film can run
    // at any real time of day (the booking service rejects past times).
    const session = `s-${today}-am`;
    await saveSession(db, { id: session, date: today, startMinute: 540, endMinute: 780 });
    const now = new Date();
    async function appointment(id, patientId, startMinute, duration, status = 'booked') {
        const visitId = `v-${id}`;
        await rest(`appointments/${id}`, { patientId, sessionId: session, date: today, startMinute, duration, kind: 'booked', visitId, status, revision: 0, createdAt: now, updatedAt: now });
        for (let m = startMinute; m < startMinute + duration; m += 15) await rest(`appointmentSlots/${today}_${m}`, { appointmentId: id, date: today, minute: m });
        return visitId;
    }
    const dineshVisit = await appointment('a-dinesh', 'p-dinesh', 540, 30, 'in_progress');
    await visit(dineshVisit, { patientId: 'p-dinesh', date: today, time: '09:04', complaint: 'Lower back pain after lifting',
        diagnosis: 'Mechanical low back strain', prescriptions: [rx('inv-paracetamol', '1 g', 'Three times daily', '5 days', 'After food', 15)],
        patientInstructions: 'Gentle stretching. Avoid heavy lifting for a week.', consultationFee: 2500, medicineFee: 75 }, { appointmentId: 'a-dinesh' });
    await appointment('a-malini', 'p-malini', 570, 60);
    await appointment('a-ayesha', 'p-ayesha', 630, 30);
    await appointment('a-ruwan', 'p-ruwan', 660, 30);
    await appointment('a-priyanka', 'p-priyanka', 720, 45);

    // An unfinished consultation saved earlier, to show recovery.
    const draftId = doc(collection(db, 'visits')).id;
    await saveVisitDraft(db, { draftId, visitId: draftId, mode: 'new', user,
        form: { ...blank, patientId: 'p-thilini', date: addDays(today, -1), time: '18:40', complaint: 'Recurring headaches, worse in the evening', diagnosis: '', consultationFee: '', medicineFee: '' } });

    await terminate(db);
    await deleteApp(app);
    console.log(`[world] Fictional clinic ready for ${today}`);
    return { today, doctorUid: user.uid };
}

import { useEffect, useState } from 'react';
import { collection, doc, getDocFromServer, getDocsFromServer, orderBy, query } from 'firebase/firestore';
import { ArrowLeft, PackageCheck } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../config/firebase';
import Loader from '../components/Loader';
import PatientSafetySummary from '../components/PatientSafetySummary';
import VisitTreatment from '../components/VisitTreatment';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { DispensingError, newDispensingOperationId, recordDispensing } from '../services/dispensing';
import { dispensingStatus } from '../utils/dispensing';
import { patientIdentity } from '../utils/patients';

function rowsFor(visit, dispensing) {
    const current = new Map((dispensing?.items || []).map(item => [`${item.prescriptionIndex}:${item.medicineName}`, item]));
    const rows = (visit.prescriptions || []).map((item, prescriptionIndex) => {
        const recorded = current.get(`${prescriptionIndex}:${item.name}`);
        if (recorded) current.delete(`${prescriptionIndex}:${item.name}`);
        return {
            prescriptionIndex, medicineName: item.name, inventoryId: recorded?.inventoryId || (!dispensing ? item.inventoryId || '' : ''),
            quantity: recorded ? String(recorded.quantity) : !dispensing && item.quantity != null ? String(item.quantity) : '',
            dosage: item.dosage || '', frequency: item.frequency || '', duration: item.duration || '', notes: item.notes || '',
            previousOnly: false,
        };
    });
    for (const item of current.values()) rows.push({
        ...item, quantity: String(item.quantity), dosage: '', frequency: '', duration: '', notes: '', previousOnly: true,
    });
    return rows;
}

export default function DispensingForm() {
    const { id } = useParams();
    const { currentUser, userRole, userName } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const [visit, setVisit] = useState(null);
    const [patient, setPatient] = useState(null);
    const [inventory, setInventory] = useState([]);
    const [dispensing, setDispensing] = useState(null);
    const [rows, setRows] = useState([]);
    const [reviewed, setReviewed] = useState(false);
    const [operationId, setOperationId] = useState(() => newDispensingOperationId(db));
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const visitSnapshot = await getDocFromServer(doc(db, 'visits', id));
                if (!visitSnapshot.exists()) throw new Error('missing-visit');
                const loadedVisit = { id: visitSnapshot.id, ...visitSnapshot.data() };
                const [patientSnapshot, inventorySnapshot, dispensingSnapshot] = await Promise.all([
                    getDocFromServer(doc(db, 'patients', loadedVisit.patientId)),
                    getDocsFromServer(query(collection(db, 'inventory'), orderBy('name'))),
                    getDocFromServer(doc(db, 'dispensings', id)),
                ]);
                if (!patientSnapshot.exists()) throw new Error('missing-patient');
                const loadedDispensing = dispensingSnapshot.exists() ? { id: dispensingSnapshot.id, ...dispensingSnapshot.data() } : null;
                if (!active) return;
                setVisit(loadedVisit);
                setPatient({ id: patientSnapshot.id, ...patientSnapshot.data() });
                setInventory(inventorySnapshot.docs.map(item => ({ id: item.id, ...item.data() })));
                setDispensing(loadedDispensing);
                setRows(rowsFor(loadedVisit, loadedDispensing));
            } catch {
                if (active) setError('The visit, patient, inventory, or latest dispensing status could not be loaded. No stock was changed.');
            } finally { if (active) setLoading(false); }
        })();
        return () => { active = false; };
    }, [id]);

    function changeRow(index, field, value) {
        setRows(previous => previous.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: value } : row));
        setReviewed(false);
        setError('');
        setOperationId(newDispensingOperationId(db));
    }

    async function submit(event) {
        event.preventDefault();
        if (saving) return;
        if (!navigator.onLine) return setError('You are offline. No dispensing was recorded and no stock was changed.');
        const nextHasQuantity = rows.some(row => Number(row.quantity) > 0);
        if (dispensing?.items?.length && !nextHasQuantity && !window.confirm('Reverse all recorded dispensing and return its quantities to stock? The reversal will remain in the audit history.')) return;
        setSaving(true); setError('');
        try {
            await recordDispensing(db, {
                visitId: id, expectedRevision: dispensing?.revision ?? null, operationId,
                items: rows, reviewed, user: { uid: currentUser.uid, role: userRole, name: userName },
            });
            showToast(dispensing ? 'Dispensing correction recorded.' : 'Dispensing recorded.', 'success');
            navigate('/patients/' + visit.patientId);
        } catch (failure) {
            setError(failure instanceof DispensingError ? failure.message : failure.code === 'permission-denied'
                ? 'Your account cannot record dispensing. No stock was changed.'
                : 'Dispensing could not be confirmed. Retry without changing the form; the same operation will not alter stock twice.');
        } finally { setSaving(false); }
    }

    if (loading) return <Loader text="Loading dispensing record..." />;
    if (error && !visit) return <div role="alert" className="workflow-error space-y-3"><p>{error}</p><Link className="btn btn-secondary" to="/visits">Back to visits</Link></div>;
    const status = dispensingStatus(visit, dispensing);
    const nextHasQuantity = rows.some(row => Number(row.quantity) > 0);
    const submitLabel = !dispensing ? nextHasQuantity ? 'Record dispensing' : 'Record no clinic dispensing'
        : !nextHasQuantity && dispensing.items?.length ? 'Reverse dispensing' : 'Save dispensing correction';

    return <div className="space-y-5 max-w-5xl mx-auto">
        <header className="workflow-header"><div><p className="workflow-eyebrow">Separate stock record</p><h1>Dispensing</h1>
            <p className="text-sm text-slate-600">{patient.name} · {patientIdentity(patient)}</p></div>
            <Link className="btn btn-secondary" to={'/patients/' + patient.id}><ArrowLeft size={18} />Patient record</Link></header>
        {userRole !== 'doctor' && <p role="alert" className="workflow-error">A doctor account is required to record, correct, or reverse dispensing. The clinical visit remains saved.</p>}
        <PatientSafetySummary patient={patient} />
        <section className="workflow-panel space-y-3"><h2>Clinical treatment (read only)</h2><VisitTreatment visit={visit} />
            <p className="text-sm text-slate-600">Clinical treatment is already saved. Changes here record what the clinic actually dispensed and adjust stock; they do not alter the prescription.</p></section>
        <form className="workflow-panel space-y-5" onSubmit={submit}>
            <div><h2>Actual clinic dispensing</h2><p className="text-sm font-semibold mt-1">{status.label}</p></div>
            {rows.length ? rows.map((row, index) => <div className="rounded-lg border border-slate-200 p-4 space-y-3" key={`${row.prescriptionIndex}:${row.medicineName}:${index}`}>
                <div><p className="font-bold">{row.medicineName}</p>
                    {row.previousOnly ? <p className="text-sm text-amber-800">Previously dispensed item no longer present in the current treatment. Set it to zero to return that stock.</p>
                        : <p className="text-sm text-slate-600">{[row.dosage, row.frequency, row.duration, row.notes].filter(Boolean).join(' · ')}</p>}</div>
                <div className="grid sm:grid-cols-2 gap-4">
                    <label className="workflow-field">Inventory item
                        <select className="input" value={row.inventoryId} onChange={event => changeRow(index, 'inventoryId', event.target.value)}>
                            <option value="">Select stock item</option>
                            {inventory.map(item => <option value={item.id} key={item.id}>{item.name} · {item.stock} {item.unit || ''}</option>)}
                        </select></label>
                    <label className="workflow-field">Actual quantity dispensed
                        <input className="input" type="number" min="0" step="any" value={row.quantity} onChange={event => changeRow(index, 'quantity', event.target.value)} /></label>
                </div>
            </div>) : <p>No structured prescription lines are available. Recording no clinic dispensing will create an explicit status without changing stock.</p>}
            <label className="flex gap-3 items-start"><input type="checkbox" required checked={reviewed} disabled={saving || userRole !== 'doctor'} onChange={event => setReviewed(event.target.checked)} />
                <span>I checked the patient, medicine directions, selected inventory items, and actual quantities. I understand corrections apply only the stock difference and reversals return previously recorded quantities.</span></label>
            {error && <p role="alert" className="workflow-error">{error}</p>}
            <div className="flex flex-wrap gap-3 justify-end"><Link className="btn btn-secondary" to={'/patients/' + patient.id}>Cancel</Link>
                <button className="btn btn-primary" type="submit" disabled={saving || userRole !== 'doctor'}><PackageCheck size={18} />{saving ? 'Recording…' : submitLabel}</button></div>
        </form>
    </div>;
}

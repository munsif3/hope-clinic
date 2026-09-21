import { useState, useEffect, useRef } from 'react';
import { db } from '../config/firebase';
import { collection, getDocs, query, orderBy, doc, getDoc } from 'firebase/firestore';
import { useNavigate, useSearchParams, useParams, Link } from 'react-router-dom';
import { Save, Mic, MicOff, ArrowLeft } from 'lucide-react';
import PrescriptionListInput from '../components/PrescriptionListInput';
import InventoryQuickAddModal from '../components/InventoryQuickAddModal';
import InvestigationListInput from '../components/InvestigationListInput';
import Loader from '../components/Loader';
import VisitTreatment from '../components/VisitTreatment';
import { useToast } from '../contexts/ToastContext';
import { useAuth } from '../contexts/AuthContext';
import { newVisit, visitRevision, validateVisit } from '../utils/visits';
import { previousVisits } from '../utils/consultations';
import { patientIdentity } from '../utils/patients';
import usePatientVisits from '../hooks/usePatientVisits';
import PatientPicker from '../components/PatientPicker';
import PatientSafetySummary from '../components/PatientSafetySummary';
import PreviousVisitContext from '../components/PreviousVisitContext';
import ConsultationReview from '../components/ConsultationReview';
import { draftKey, readDraft, writeDraft } from '../utils/visitDrafts';
import { saveVisit, VisitSaveError } from '../services/saveVisit';
import { discardVisitDraft, editDraftId, loadVisitDraft, saveVisitDraft, VisitDraftError } from '../services/visitDrafts';

export default function VisitForm() {
    const { id } = useParams();
    const [params] = useSearchParams();
    const { currentUser } = useAuth();
    const patientId = params.get('patientId') || '';
    const followupId = params.get('followupId') || '';
    const appointmentId = params.get('appointmentId') || '';
    const requestedDraftId = params.get('draftId') || '';
    const scope = id ? 'edit:' + id : appointmentId ? 'appointment:' + appointmentId : requestedDraftId ? 'draft:' + requestedDraftId : 'new:' + patientId + ':' + followupId;
    return <VisitEditor key={currentUser.uid + scope} id={id} initialPatientId={patientId} followupId={followupId} appointmentId={appointmentId}
        requestedDraftId={requestedDraftId} storageKey={draftKey(currentUser.uid, scope)} />;
}

function VisitEditor({ id, initialPatientId, followupId, appointmentId, requestedDraftId, storageKey }) {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const { currentUser, userRole, userName } = useAuth();
    const [patients, setPatients] = useState([]);
    const [inventory, setInventory] = useState([]);
    const [formData, setFormData] = useState(() => newVisit(initialPatientId));
    const [initialLoading, setInitialLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [appointmentError, setAppointmentError] = useState('');
    const [retry, setRetry] = useState(0);
    const [loading, setLoading] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [reviewOpen, setReviewOpen] = useState(false);
    const errorRef = useRef(null);
    const [dirty, setDirty] = useState(false);
    const [recovery, setRecovery] = useState(null);
    const [clinicRecovery, setClinicRecovery] = useState(null);
    const [clinicDraftRevision, setClinicDraftRevision] = useState(null);
    const [draftStatus, setDraftStatus] = useState('');
    const [isAddMedicineModalOpen, setIsAddMedicineModalOpen] = useState(false);
    const [newMedicineName, setNewMedicineName] = useState('');
    const [medicineRow, setMedicineRow] = useState(null);
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef(null);
    const revisionRef = useRef(null);
    const [initialVisitId] = useState(() => id || requestedDraftId || doc(collection(db, 'visits')).id);
    const visitIdRef = useRef(initialVisitId);
    const draftIdRef = useRef(requestedDraftId || (id ? editDraftId(id) : initialVisitId));
    const savingRef = useRef(false);
    const history = usePatientVisits(formData.patientId);
    const earlier = previousVisits(history.visits, formData.patientId, id, formData.date, formData.time);
    const selectedPatient = patients.find(patient => patient.id === formData.patientId);
    const canComplete = userRole === 'doctor' && Boolean(userName?.trim());

    useEffect(() => { if (saveError && !reviewOpen) errorRef.current?.focus(); }, [saveError, reviewOpen]);

    useEffect(() => {
        let active = true;
        async function load() {
            try {
                const [patientSnapshot, inventorySnapshot, visitSnapshot, appointmentSnapshot] = await Promise.all([
                    getDocs(query(collection(db, 'patients'), orderBy('name'))),
                    getDocs(query(collection(db, 'inventory'), orderBy('name'))),
                    id ? getDoc(doc(db, 'visits', id)) : Promise.resolve(null),
                    appointmentId && !id ? getDoc(doc(db, 'appointments', appointmentId)) : Promise.resolve(null),
                ]);
                if (id && !visitSnapshot.exists()) throw new Error('missing-visit');
                const appointment = appointmentSnapshot?.data();
                if (appointmentId && !id) {
                    if (!appointment || appointment.patientId !== initialPatientId || appointment.status !== 'in_progress') {
                        setAppointmentError('This booking is not an active consultation. Return to Today to open its current state.');
                        return;
                    }
                    visitIdRef.current = appointment.visitId;
                    draftIdRef.current = requestedDraftId || appointment.visitId;
                }
                const clinicDraft = await loadVisitDraft(db, draftIdRef.current);
                if (!active) return;
                if (clinicDraft && (clinicDraft.visitId !== visitIdRef.current || clinicDraft.mode !== (id ? 'edit' : 'new') ||
                    (initialPatientId && clinicDraft.patientId !== initialPatientId) || (clinicDraft.appointmentId || '') !== appointmentId)) {
                    throw new Error('draft-identity-mismatch');
                }
                setPatients(patientSnapshot.docs.map(item => ({ ...item.data(), id: item.id })));
                setInventory(inventorySnapshot.docs.map(item => ({ ...item.data(), id: item.id })));
                if (visitSnapshot) {
                    const data = visitSnapshot.data();
                    setFormData({ ...newVisit(), ...data });
                    revisionRef.current = visitRevision(data);
                }
                if (clinicDraft) setClinicRecovery(clinicDraft);
                try {
                    const candidate = readDraft(window.sessionStorage, storageKey);
                    if (candidate && (!id || candidate.visitId === id) && (!appointment || candidate.visitId === appointment.visitId) &&
                        (!initialPatientId || candidate.form.patientId === initialPatientId)) setRecovery(candidate);
                }
                catch { setDraftStatus('unavailable'); }
                setLoadError(false);
            } catch {
                if (active) setLoadError(true);
            } finally {
                if (active) setInitialLoading(false);
            }
        }
        load();
        return () => { active = false; };
    }, [id, initialPatientId, appointmentId, requestedDraftId, retry, storageKey]);

    useEffect(() => {
        if (!dirty || initialLoading || recovery || clinicRecovery || loadError) return;
        try {
            writeDraft(window.sessionStorage, storageKey, {
                visitId: visitIdRef.current, visitRevision: revisionRef.current,
                draftId: draftIdRef.current, draftRevision: clinicDraftRevision, form: formData,
            });
            setDraftStatus('saved');
        } catch { setDraftStatus('unavailable'); }
    }, [formData, dirty, initialLoading, recovery, clinicRecovery, loadError, storageKey, clinicDraftRevision]);

    useEffect(() => {
        if (!dirty) return;
        const warn = event => { event.preventDefault(); event.returnValue = ''; };
        const guardLinks = event => {
            if (!event.target.closest('a[href]')) return;
            if (savingRef.current || !window.confirm('These changes are only in this tab. Leave without using Save unfinished?')) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('beforeunload', warn);
        document.addEventListener('click', guardLinks, true);
        return () => {
            window.removeEventListener('beforeunload', warn);
            document.removeEventListener('click', guardLinks, true);
        };
    }, [dirty]);

    useEffect(() => {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) return;
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.lang = 'en-US';
        recognition.onresult = event => {
            let transcript = '';
            for (let index = event.resultIndex; index < event.results.length; index++) {
                if (event.results[index].isFinal) transcript += event.results[index][0].transcript;
            }
            if (transcript && !savingRef.current) {
                setFormData(previous => ({ ...previous, notes: (previous.notes + ' ' + transcript).trim() }));
                setDirty(true);
            }
        };
        recognition.onend = () => setIsListening(false);
        recognition.onerror = () => { setIsListening(false); showToast('Dictation stopped. You can continue typing.', 'error'); };
        recognitionRef.current = recognition;
        return () => {
            recognition.onresult = null; recognition.onend = null; recognition.onerror = null;
            recognition.abort(); recognitionRef.current = null;
        };
    }, [showToast]);

    function toggleListening() {
        if (!recognitionRef.current) return showToast('Dictation is not supported in this browser.', 'error');
        try {
            if (isListening) recognitionRef.current.stop();
            else recognitionRef.current.start();
            setIsListening(!isListening);
        } catch { setIsListening(false); showToast('Could not start dictation. You can continue typing.', 'error'); }
    }
    function changeForm(update) {
        setDirty(true); setSaveError('');
        setFormData(previous => ({ ...previous, ...update }));
    }
    const handleChange = event => changeForm({ [event.target.name]: event.target.value });
    const handlePrescriptionsChange = prescriptions => changeForm({ prescriptions });
    const handleInvestigationsChange = investigations => changeForm({ investigations });
    function handleOpenAddMedicine(name, index) {
        setNewMedicineName(name); setMedicineRow(index); setIsAddMedicineModalOpen(true);
    }
    function handleMedicineAdded(item) {
        setInventory(previous => [...previous, item].sort((a, b) => a.name.localeCompare(b.name)));
        if (medicineRow != null) changeForm({ prescriptions: formData.prescriptions.map((row, index) =>
            index === medicineRow ? { ...row, name: item.name, inventoryId: item.id } : row) });
        showToast('Medicine added to inventory.', 'success');
    }
    function restoreDraft() {
        visitIdRef.current = recovery.visitId;
        draftIdRef.current = recovery.draftId || draftIdRef.current;
        revisionRef.current = recovery.visitRevision ?? recovery.revision ?? revisionRef.current;
        setClinicDraftRevision(recovery.draftRevision ?? clinicRecovery?.revision ?? null);
        setFormData({ ...newVisit(initialPatientId), ...recovery.form });
        setDirty(true); setRecovery(null); setClinicRecovery(null);
    }
    function discardDraft() {
        try { window.sessionStorage.removeItem(storageKey); } catch { /* No clinical records are affected. */ }
        setRecovery(null);
    }
    function resumeClinicDraft() {
        visitIdRef.current = clinicRecovery.visitId;
        draftIdRef.current = clinicRecovery.id;
        revisionRef.current = clinicRecovery.baseVisitRevision ?? revisionRef.current;
        setFormData({ ...newVisit(initialPatientId), ...clinicRecovery.form });
        setClinicDraftRevision(clinicRecovery.revision);
        setDirty(false); setClinicRecovery(null); setRecovery(null); setDraftStatus('');
        try { window.sessionStorage.removeItem(storageKey); } catch { /* The protected clinic draft remains available. */ }
    }
    async function discardClinicDraft() {
        if (!window.confirm('Discard this saved unfinished consultation? Completed visits and stock will not be changed.')) return;
        setLoading(true); setSaveError('');
        try {
            await discardVisitDraft(db, {
                draftId: clinicRecovery.id, expectedRevision: clinicRecovery.revision,
                user: { uid: currentUser.uid, role: userRole, name: userName },
            });
            setClinicRecovery(null); setClinicDraftRevision(null);
            showToast('Unfinished consultation discarded.', 'success');
        } catch (error) {
            setSaveError(error instanceof VisitDraftError ? error.message : 'The unfinished consultation could not be discarded. Reload before trying again.');
        } finally { setLoading(false); }
    }
    async function saveUnfinished() {
        if (savingRef.current) return;
        if (!navigator.onLine) return setSaveError('You are offline. Changes remain in this tab; reconnect before using Save unfinished.');
        savingRef.current = true; recognitionRef.current?.stop(); setLoading(true); setSaveError('');
        try {
            const result = await saveVisitDraft(db, {
                draftId: draftIdRef.current, visitId: visitIdRef.current, mode: id ? 'edit' : 'new',
                expectedRevision: clinicDraftRevision, baseVisitRevision: revisionRef.current,
                form: formData, appointmentId, triggeringFollowupId: followupId,
                user: { uid: currentUser.uid, role: userRole, name: userName },
            });
            setClinicDraftRevision(result.revision); setDirty(false); setDraftStatus('');
            try { window.sessionStorage.removeItem(storageKey); } catch { /* The clinic draft is the durable copy. */ }
            showToast('Unfinished consultation saved. Resume it from Visits or Today.', 'success');
        } catch (error) {
            setSaveError(error instanceof VisitDraftError ? error.message : error.code === 'permission-denied'
                ? 'Your account cannot save unfinished consultations. Your entries remain in this tab.'
                : 'The unfinished consultation could not be saved. Your entries remain in this tab; check the connection and retry.');
        } finally { savingRef.current = false; setLoading(false); }
    }
    async function handleSubmit(event) {
        event.preventDefault();
        if (savingRef.current) return;
        if (!navigator.onLine) {
            setSaveError('You are offline. Keep this tab open and save the visit when you reconnect.');
            return;
        }
        savingRef.current = true;
        recognitionRef.current?.stop();
        setLoading(true); setSaveError('');
        try {
            await saveVisit(db, {
                visitId: visitIdRef.current, isNew: !id, expectedRevision: revisionRef.current,
                form: formData, triggeringFollowupId: followupId,
                appointmentId,
                draftId: draftIdRef.current, expectedDraftRevision: clinicDraftRevision,
                user: { uid: currentUser.uid, role: userRole, name: userName },
            });
            setDirty(false); setClinicDraftRevision(null);
            try { window.sessionStorage.removeItem(storageKey); } catch { /* The clinical save succeeded. */ }
            showToast('Clinical visit completed. Record dispensing separately if the clinic supplied medicine.', 'success');
            navigate('/patients/' + formData.patientId);
        } catch (error) {
            setSaveError(error instanceof VisitSaveError ? error.message :
                error.code === 'permission-denied'
                    ? 'Your account cannot complete this save. Your entries are kept; ask the clinic administrator to check access.'
                    : 'The visit could not be saved. Your entries are kept. Check your connection and try again.');
        } finally { savingRef.current = false; setLoading(false); }
    }

    if (initialLoading) return <Loader text="Loading consultation..." />;
    if (appointmentError) return <div role="alert" className="workflow-error space-y-3"><p>{appointmentError}</p><Link className="btn btn-secondary" to="/today">Open Today</Link></div>;
    if (loadError) return <div role="alert" className="card space-y-4"><p>Could not load the consultation. No changes have been saved.</p><button className="btn btn-secondary" onClick={() => { setInitialLoading(true); setRetry(value => value + 1); }}>Try again</button></div>;

    if (!Array.isArray(formData.prescriptions) || !Array.isArray(formData.investigations)) return <div role="alert" className="workflow-error">This treatment format cannot be edited safely. Open the original patient record; no data was changed.</div>;

    function requestReview(event) {
        event.preventDefault();
        if (!canComplete) { setSaveError(userRole === 'doctor' ? 'Add the treating doctor name to this account before completing a clinical visit.' : 'A doctor account is required to review and complete a clinical visit. Use Save unfinished instead.'); return; }
        const message = validateVisit(formData);
        if (message) { setSaveError(message); return; }
        setSaveError(''); setReviewOpen(true);
    }

    return (
        <div className="consultation-workspace space-y-5">
            <header className="workflow-header">
                <div className="min-w-0"><p className="workflow-eyebrow">{id ? 'Edit consultation' : 'New consultation'}</p>
                    <h1>{selectedPatient?.name || 'Start a consultation'}</h1>
                    {selectedPatient && <p className="text-sm text-slate-600">{patientIdentity(selectedPatient)}</p>}
                </div>
                <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => {
                    if (!dirty || window.confirm('These changes are only in this tab. Leave without using Save unfinished?')) navigate(-1);
                }}><ArrowLeft size={18} />Back</button>
            </header>
            {clinicRecovery && <section className="workflow-panel space-y-3" role="status">
                <p><strong>Saved unfinished consultation found.</strong> It is separate from completed visits and has not changed stock or completed an appointment.</p>
                <p className="text-sm text-slate-600">Last saved by {clinicRecovery.updatedByName || 'an approved clinic account'}.</p>
                <div className="flex flex-wrap gap-3"><button type="button" className="btn btn-primary" disabled={loading} onClick={resumeClinicDraft}>Resume saved draft</button>
                    <button type="button" className="btn btn-secondary" disabled={loading} onClick={discardClinicDraft}>Discard saved draft</button></div>
            </section>}
            {recovery && <section className="workflow-panel space-y-3" role="status">
                <p>A newer or unsaved recovery copy was found only in this tab. Restoring it may still conflict with a saved draft changed elsewhere.</p>
                <div className="flex flex-wrap gap-3"><button type="button" className="btn btn-secondary" onClick={restoreDraft}>Restore tab recovery</button>
                    <button type="button" className="btn btn-secondary" onClick={discardDraft}>Discard tab recovery</button></div>
            </section>}
            {saveError && <p ref={errorRef} tabIndex={-1} role="alert" className="workflow-error">{saveError}</p>}
            {!canComplete && <p role="status" className="workflow-panel text-sm">You can save unfinished work with this account. Clinical completion requires a doctor account with a recorded name.</p>}
            {appointmentId && <p className="workflow-panel text-sm">Linked to the appointment. Save unfinished keeps it in consultation; completing the clinical visit closes it on Today. <Link className="workflow-link" to="/today">Return to Today</Link></p>}
            {!formData.patientId && !recovery && !clinicRecovery && <PatientPicker patients={patients} onSelect={value => navigate('/visits/new?patientId=' + encodeURIComponent(value))} />}
            {formData.patientId && !selectedPatient && <p role="alert" className="workflow-error">The selected patient is no longer available. Open Patients to verify the record before continuing.</p>}
            {selectedPatient && <>
                <PatientSafetySummary patient={selectedPatient} />
                <div className="consultation-grid">
                    <form onSubmit={requestReview} noValidate className="min-w-0">
                        <fieldset disabled={loading || Boolean(recovery) || Boolean(clinicRecovery)} className="workflow-panel consultation-entry min-w-0">
                            <legend className="sr-only">Consultation details</legend>
                            <section className="consultation-section">
                                <h2>Today's consultation</h2>
                                <details><summary>Visit date and time · {formData.date} · {formData.time}</summary>
                                    <div className="grid sm:grid-cols-2 gap-4 mt-3">
                                        <label className="workflow-field" htmlFor="date">Date<input id="date" name="date" type="date" className="input" value={formData.date} onChange={handleChange} required /></label>
                                        <label className="workflow-field" htmlFor="time">Time<input id="time" name="time" type="time" className="input" value={formData.time} onChange={handleChange} required /></label>
                                    </div>
                                </details>
                                <label className="workflow-field" htmlFor="complaint">Chief complaint / change since last visit
                                    <textarea id="complaint" name="complaint" rows="2" className="input" value={formData.complaint} onChange={handleChange} placeholder="What brought the patient in today?" /></label>
                                <label className="workflow-field" htmlFor="diagnosis">Diagnosis
                                    <input id="diagnosis" name="diagnosis" className="input" value={formData.diagnosis} onChange={handleChange} required />
                                    <span className="text-sm text-slate-600 font-normal">Required to complete the clinical visit. Save unfinished can remain incomplete.</span></label>
                                <details open={Boolean(formData.notes) || undefined}><summary>Private clinical notes {formData.notes ? '· entered' : '(optional)'}</summary>
                                    <div className="space-y-3 mt-3"><label className="workflow-field" htmlFor="notes">Clinical notes / improvements — not printed
                                        <textarea id="notes" name="notes" rows="4" className="input" value={formData.notes} onChange={handleChange} /></label>
                                        <button type="button" onClick={toggleListening} className="btn btn-secondary">{isListening ? <MicOff size={18} /> : <Mic size={18} />}{isListening ? 'Stop listening' : 'Dictate notes (English)'}</button>
                                    </div>
                                </details>
                            </section>
                            <section className="consultation-section">
                                <h2>Treatment & patient advice</h2>
                                {formData.prescription && <VisitTreatment visit={{ prescription: formData.prescription }} />}
                                <PrescriptionListInput label="Prescriptions" items={formData.prescriptions} onChange={handlePrescriptionsChange} inventory={inventory}
                                    onAddNewMedicine={userRole === 'doctor' ? handleOpenAddMedicine : undefined} />
                                <label className="workflow-field" htmlFor="patientInstructions">Instructions for the patient — printed
                                    <textarea id="patientInstructions" name="patientInstructions" rows="2" className="input" value={formData.patientInstructions} onChange={handleChange} /></label>
                                <details open={formData.investigations.length > 0 || undefined}><summary>Investigations / labs {formData.investigations.length ? '· ' + formData.investigations.length : '(optional)'}</summary>
                                    <div className="mt-3"><InvestigationListInput label="Investigations advised" items={formData.investigations} onChange={handleInvestigationsChange} /></div>
                                </details>
                            </section>
                            <section className="consultation-section">
                                <h2>Return plan & fees</h2>
                                <details open={Boolean(formData.nextVisitDate || formData.nextVisitTime) || undefined}><summary>Follow-up date and time {formData.nextVisitDate ? '· ' + formData.nextVisitDate : '(optional)'}</summary>
                                    <p className="text-sm text-slate-600 mt-3">This creates a follow-up record. Appointment capacity is not checked.</p>
                                    <div className="grid sm:grid-cols-2 gap-4 mt-3">
                                        <label className="workflow-field" htmlFor="nextVisitDate">Return date<input id="nextVisitDate" name="nextVisitDate" type="date" className="input" value={formData.nextVisitDate} onChange={handleChange} /></label>
                                        <label className="workflow-field" htmlFor="nextVisitTime">Return time (optional)<input id="nextVisitTime" name="nextVisitTime" type="time" className="input" value={formData.nextVisitTime} onChange={handleChange} /></label>
                                    </div>
                                </details>
                                <details open={Boolean(formData.consultationFee || formData.medicineFee) || undefined}><summary>Fees · Rs. {Number(formData.consultationFee || 0) + Number(formData.medicineFee || 0)}</summary>
                                    <div className="grid sm:grid-cols-2 gap-4 mt-3">
                                        <label className="workflow-field" htmlFor="consultationFee">Consultation fee (Rs.)<input id="consultationFee" name="consultationFee" type="number" min="0" step="any" className="input" value={formData.consultationFee} onChange={handleChange} /></label>
                                        <label className="workflow-field" htmlFor="medicineFee">Medicine fee (Rs.)<input id="medicineFee" name="medicineFee" type="number" min="0" step="any" className="input" value={formData.medicineFee} onChange={handleChange} /></label>
                                    </div>
                                </details>
                            </section>
                        </fieldset>
                        <footer className="consultation-actions">
                            <div className="space-y-1"><p role="status" className="text-sm">{dirty ? draftStatus === 'saved' ? 'Changes are recoverable only in this tab · use Save unfinished for clinic storage' : 'Recovery unavailable · keep this page open and use Save unfinished' : clinicDraftRevision !== null ? 'Unfinished consultation saved to clinic · not a completed visit' : 'Not yet saved to clinic'}</p>
                                <details><summary className="text-xs">About saving</summary><p className="text-xs mt-1">Save unfinished is protected, resumable clinic storage. It does not complete appointments or change stock. Review & finish creates the clinical visit; dispensing remains separate.</p></details></div>
                            <div className="flex flex-wrap gap-3"><button type="button" className="btn btn-secondary" disabled={loading || Boolean(recovery) || Boolean(clinicRecovery) || !selectedPatient} onClick={saveUnfinished}><Save size={18} />Save unfinished</button>
                                <button type="submit" className="btn btn-primary" disabled={loading || Boolean(recovery) || Boolean(clinicRecovery) || !canComplete}><Save size={18} />Review & finish</button></div>
                        </footer>
                    </form>
                    <PreviousVisitContext key={selectedPatient.id + ':' + (earlier[0]?.id || '')} patient={selectedPatient}
                        history={{ ...history, visits: earlier }} disabled={loading || Boolean(recovery) || Boolean(clinicRecovery)} onReuse={rows => {
                            changeForm({ prescriptions: [...formData.prescriptions, ...rows] });
                            showToast('Selected treatment added for review. Previous quantities and stock links were cleared.', 'success');
                        }} />
                </div>
            </>}
            {reviewOpen && selectedPatient && <ConsultationReview patient={selectedPatient} visit={formData} loading={loading} error={saveError}
                onCancel={() => { setReviewOpen(false); setSaveError(''); }} onSave={handleSubmit} />}
            <InventoryQuickAddModal isOpen={isAddMedicineModalOpen} onClose={() => setIsAddMedicineModalOpen(false)} initialName={newMedicineName} onAdded={handleMedicineAdded} />
        </div>
    );
}

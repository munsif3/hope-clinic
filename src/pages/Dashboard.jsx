import { createElement, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { Link } from 'react-router-dom';
import {
    ArrowRight,
    CalendarDays,
    ClipboardCheck,
    Clock3,
    FilePenLine,
    PackageSearch,
    Pill,
    Search,
    Stethoscope,
} from 'lucide-react';
import { db } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import useClinicSchedule from '../hooks/useClinicSchedule';
import Loader from '../components/Loader';
import { formatCurrency } from '../utils/formatters';
import { clinicDate, minuteTime, STATUS_LABELS } from '../utils/scheduling';
import { dashboardSnapshot, draftResumePath } from '../utils/dashboard';

const EMPTY_SUPPORTING_DATA = { visits: [], drafts: [], inventory: [], dispensings: [] };

function appointmentPath(appointment) {
    if (appointment.status !== 'in_progress') return '/today';
    const params = new URLSearchParams({ patientId: appointment.patientId, appointmentId: appointment.id });
    return `/visits/new?${params.toString()}`;
}

function AttentionCard({ icon, tone, count, title, detail, to, action }) {
    return <Link className={`attention-card tone-${tone}`} to={to}>
        <div className="attention-card-icon">{createElement(icon, { size: 20, 'aria-hidden': true })}</div>
        <div className="min-w-0"><div className="attention-card-heading"><strong>{count}</strong><span>{title}</span></div><p>{detail}</p></div>
        <span className="attention-card-action">{action}<ArrowRight size={16} aria-hidden="true" /></span>
    </Link>;
}

export default function Dashboard() {
    const today = clinicDate();
    const schedule = useClinicSchedule(today);
    const { userName } = useAuth();
    const [supporting, setSupporting] = useState(EMPTY_SUPPORTING_DATA);
    const [supportingLoading, setSupportingLoading] = useState(true);
    const [supportingError, setSupportingError] = useState(false);
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        let active = true;
        setSupportingLoading(true);
        (async () => {
            try {
                const [visitSnapshot, draftSnapshot, inventorySnapshot, dispensingSnapshot] = await Promise.all([
                    getDocs(query(collection(db, 'visits'), orderBy('date', 'desc'), limit(50))),
                    getDocs(query(collection(db, 'visitDrafts'), orderBy('updatedAt', 'desc'), limit(20))),
                    getDocs(collection(db, 'inventory')),
                    getDocs(collection(db, 'dispensings')),
                ]);
                if (!active) return;
                setSupporting({
                    visits: visitSnapshot.docs.map(item => ({ id: item.id, ...item.data() })),
                    drafts: draftSnapshot.docs.map(item => ({ id: item.id, ...item.data() })),
                    inventory: inventorySnapshot.docs.map(item => ({ id: item.id, ...item.data() })),
                    dispensings: dispensingSnapshot.docs.map(item => ({ id: item.id, ...item.data() })),
                });
                setSupportingError(false);
            } catch {
                if (active) setSupportingError(true);
            } finally {
                if (active) setSupportingLoading(false);
            }
        })();
        return () => { active = false; };
    }, [retry]);

    const summary = useMemo(() => dashboardSnapshot({
        appointments: schedule.appointments,
        followups: schedule.followups,
        today,
        ...supporting,
    }), [schedule.appointments, schedule.followups, supporting, today]);
    const patientById = useMemo(() => new Map(schedule.patients.map(patient => [patient.id, patient])), [schedule.patients]);
    const displayDate = new Date(`${today}T00:00:00`).toLocaleDateString('en-GB', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    const firstName = (userName || '').trim().split(/\s+/)[0];
    const ready = !schedule.loading && !supportingLoading;
    const hasAttention = summary.drafts.length || summary.dispensingAttention.length || summary.dueReviews.length || summary.lowStock.length;

    function retryAll() {
        schedule.retry();
        setRetry(value => value + 1);
    }

    return <div className="page-shell dashboard-page">
        <header className="page-header">
            <div><p className="page-kicker">Clinic overview</p><h1>{firstName ? `Good day, ${firstName}` : 'Clinic overview'}</h1>
                <p className="page-description">Start with today’s care, then close the work that still needs attention.</p></div>
            <div className="date-chip"><CalendarDays size={18} aria-hidden="true" /><span>{displayDate}</span></div>
        </header>

        <section className="dashboard-command" aria-label="Quick actions">
            <div><p className="page-kicker">Primary workspace</p><h2>Run the clinic day from Today</h2><p>See who is expected, mark arrivals, start consultations and manage working hours.</p></div>
            <div className="dashboard-command-actions">
                <Link className="btn btn-primary" to="/today"><CalendarDays size={18} />Open Today</Link>
                <Link className="btn btn-secondary" to="/patients"><Search size={18} />Find patient</Link>
                <Link className="btn btn-secondary" to="/visits/new"><Stethoscope size={18} />New consultation</Link>
            </div>
        </section>

        {(schedule.error || supportingError) && <section className="workflow-error space-y-3" role="alert">
            <p>Some clinic information could not be loaded. Do not use the counts below until the live overview is restored.</p>
            <button type="button" className="btn btn-secondary" onClick={retryAll}>Try again</button>
        </section>}
        {schedule.cached && !schedule.error && <p role="status" className="status-banner warning">Showing cached schedule information. Confirm the live connection before changing appointments.</p>}

        {!ready ? <Loader text="Preparing the clinic overview…" /> : <>
            <section className="surface dashboard-flow" aria-labelledby="today-flow-title">
                <div className="section-heading"><div><p className="page-kicker">Right now</p><h2 id="today-flow-title">Today’s flow</h2></div><Link className="text-action" to="/today">Open full schedule<ArrowRight size={16} /></Link></div>
                <div className="metric-grid" aria-label="Today’s appointment status">
                    <div className="metric"><span className="metric-value">{summary.expected}</span><span className="metric-label">Expected</span></div>
                    <div className="metric is-waiting"><span className="metric-value">{summary.waiting}</span><span className="metric-label">Waiting</span></div>
                    <div className="metric is-active"><span className="metric-value">{summary.inProgress}</span><span className="metric-label">In consultation</span></div>
                    <div className="metric is-complete"><span className="metric-value">{summary.completed}</span><span className="metric-label">Completed</span></div>
                </div>

                <div className="dashboard-agenda" aria-label="Active appointments">
                    {summary.activeAppointments.slice(0, 4).map(appointment => {
                        const patient = patientById.get(appointment.patientId);
                        return <article className="dashboard-agenda-row" key={appointment.id}>
                            <div className="dashboard-agenda-time"><Clock3 size={16} aria-hidden="true" /><strong>{minuteTime(appointment.startMinute)}</strong><span>{appointment.duration} min</span></div>
                            <div className="min-w-0"><strong>{patient?.name || 'Patient record unavailable'}</strong><p>{appointment.kind === 'walk_in' ? 'Walk-in' : 'Appointment'} · <span className={`status-text status-${appointment.status}`}>{STATUS_LABELS[appointment.status]}</span></p></div>
                            <Link className={appointment.status === 'in_progress' ? 'btn btn-primary' : 'btn btn-secondary'} to={appointmentPath(appointment)}>{appointment.status === 'in_progress' ? 'Resume' : 'View day'}</Link>
                        </article>;
                    })}
                    {!summary.activeAppointments.length && <div className="empty-state compact"><ClipboardCheck size={22} aria-hidden="true" /><div><strong>No active appointments</strong><p>Open Today to set clinic hours, book a patient or add a walk-in.</p></div></div>}
                </div>
            </section>

            <section aria-labelledby="attention-title">
                <div className="section-heading"><div><p className="page-kicker">Before you finish</p><h2 id="attention-title">Needs attention</h2></div></div>
                {!hasAttention ? <div className="status-banner success"><ClipboardCheck size={20} /><span>No unfinished consultations, due reviews, dispensing tasks or low-stock alerts.</span></div> : <div className="attention-grid">
                    {summary.drafts.length > 0 && <AttentionCard icon={FilePenLine} tone="indigo" count={summary.drafts.length} title="unfinished" detail="Saved clinical work that has not become a completed visit." to="/visits" action="Review" />}
                    {summary.dispensingAttention.length > 0 && <AttentionCard icon={Pill} tone="blue" count={summary.dispensingAttention.length} title="dispensing tasks" detail="Recent visits waiting for a dispensing record or treatment re-check." to={`/visits/${encodeURIComponent(summary.dispensingAttention[0].visit.id)}/dispensing`} action="Open next" />}
                    {summary.dueReviews.length > 0 && <AttentionCard icon={ClipboardCheck} tone="rose" count={summary.dueReviews.length} title="reviews due" detail="Review tasks due today or earlier. They are not booked appointments." to="/followups" action="Open" />}
                    {summary.lowStock.length > 0 && <AttentionCard icon={PackageSearch} tone="amber" count={summary.lowStock.length} title="low-stock items" detail="Recorded stock at or below its alert threshold." to="/inventory" action="Check" />}
                </div>}
            </section>

            <div className="dashboard-lower-grid">
                <section className="surface" aria-labelledby="unfinished-title">
                    <div className="section-heading"><div><p className="page-kicker">Recovery</p><h2 id="unfinished-title">Unfinished consultations</h2></div><span className="count-badge">{summary.drafts.length}</span></div>
                    {summary.drafts.slice(0, 3).map(draft => <article className="compact-list-row" key={draft.id}>
                        <div className="min-w-0"><strong>{patientById.get(draft.patientId)?.name || 'Patient record unavailable'}</strong><p>{draft.appointmentId ? 'Linked appointment' : draft.mode === 'edit' ? 'Unfinished visit edit' : 'Unscheduled consultation'}</p></div>
                        <Link className="text-action" to={draftResumePath(draft)}>Resume<ArrowRight size={16} /></Link>
                    </article>)}
                    {!summary.drafts.length && <div className="empty-state compact"><ClipboardCheck size={21} /><div><strong>Nothing left unfinished</strong><p>Saved drafts will appear here without being counted as completed visits.</p></div></div>}
                    {summary.drafts.length > 3 && <Link className="text-action mt-4" to="/visits">View all unfinished work<ArrowRight size={16} /></Link>}
                </section>

                <section className="surface today-record" aria-labelledby="record-title">
                    <div className="section-heading"><div><p className="page-kicker">Recorded today</p><h2 id="record-title">Completed care</h2></div></div>
                    <div className="record-number"><strong>{summary.todayVisits.length}</strong><span>completed {summary.todayVisits.length === 1 ? 'visit' : 'visits'}</span></div>
                    <div className="record-charge"><span>Recorded charges</span><strong>{formatCurrency(summary.recordedTotal)}</strong></div>
                    <p className="supporting-note">This is the value saved on clinical records, not a cash or payment reconciliation.</p>
                    <Link className="text-action" to="/visits">Open consultation history<ArrowRight size={16} /></Link>
                </section>
            </div>
        </>}
    </div>;
}

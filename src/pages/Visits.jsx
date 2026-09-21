import { useEffect, useState } from 'react';
import { collection, query, orderBy, limit, getDocs, doc, getDoc } from 'firebase/firestore';
import { Link, useNavigate } from 'react-router-dom';
import { Calendar, User, FileText, Plus } from 'lucide-react';
import { db } from '../config/firebase';
import { formatDate, formatCurrency } from '../utils/formatters';
import Loader from '../components/Loader';

function resumePath(draft) {
    const draftId = encodeURIComponent(draft.id);
    if (draft.mode === 'edit') return `/visits/${encodeURIComponent(draft.visitId)}/edit?draftId=${draftId}`;
    const params = new URLSearchParams({ patientId: draft.patientId, draftId: draft.id });
    if (draft.appointmentId) params.set('appointmentId', draft.appointmentId);
    if (draft.triggeringFollowupId) params.set('followupId', draft.triggeringFollowupId);
    return '/visits/new?' + params.toString();
}

export default function Visits() {
    const navigate = useNavigate();
    const [visits, setVisits] = useState([]);
    const [drafts, setDrafts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const [visitSnapshot, draftSnapshot] = await Promise.all([
                    getDocs(query(collection(db, 'visits'), orderBy('date', 'desc'), limit(50))),
                    getDocs(query(collection(db, 'visitDrafts'), orderBy('updatedAt', 'desc'), limit(20))),
                ]);
                const rawVisits = visitSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
                const rawDrafts = draftSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
                const patientIds = [...new Set([...rawVisits, ...rawDrafts].map(item => item.patientId).filter(Boolean))];
                const patients = new Map(await Promise.all(patientIds.map(async patientId => {
                    const snapshot = await getDoc(doc(db, 'patients', patientId));
                    return [patientId, snapshot.exists() ? snapshot.data().name : 'Patient record unavailable'];
                })));
                if (!active) return;
                setVisits(rawVisits.map(visit => ({ ...visit, patientName: patients.get(visit.patientId) || 'Patient record unavailable' }))
                    .sort((a, b) => b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '')));
                setDrafts(rawDrafts.map(draft => ({ ...draft, patientName: patients.get(draft.patientId) || 'Patient record unavailable' })));
                setError(false);
            } catch {
                if (active) setError(true);
            } finally { if (active) setLoading(false); }
        })();
        return () => { active = false; };
    }, [retry]);

    const filteredVisits = visits.filter(visit => visit.patientName.toLowerCase().includes(searchTerm.toLowerCase()));
    const groupedVisits = filteredVisits.reduce((groups, visit) => {
        (groups[visit.date] ||= []).push(visit);
        return groups;
    }, {});

    return <div className="space-y-6">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div><h1 className="text-3xl font-bold text-slate-800">Visits</h1><p className="text-slate-600">Resume unfinished work or open completed clinical records.</p></div>
            <div className="flex flex-col sm:flex-row gap-4 w-full md:w-auto"><div className="relative">
                <input type="search" placeholder="Search completed visits..." aria-label="Search completed visits by patient" value={searchTerm}
                    onChange={event => setSearchTerm(event.target.value)} className="pl-10 pr-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary w-full md:w-64" />
                <User className="absolute left-3 top-2.5 text-slate-400" size={18} /></div>
                <Link to="/visits/new" className="btn btn-primary flex items-center justify-center gap-2 whitespace-nowrap"><Plus size={20} />New Visit</Link></div>
        </header>
        {loading ? <Loader text="Loading visits..." /> : error ? <div role="alert" className="workflow-error space-y-3"><p>Visits and unfinished consultations could not be loaded. Do not assume an empty list means there are no records.</p>
            <button className="btn btn-secondary" onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Try again</button></div> : <>
            <section className="workflow-panel space-y-3" aria-label="Unfinished consultations"><div className="workflow-header"><div><h2>Unfinished consultations · {drafts.length}</h2>
                <p className="text-sm text-slate-600">Protected drafts are not completed visits and have not changed stock.</p></div></div>
                {drafts.length ? drafts.map(draft => <article className="flex flex-wrap gap-3 justify-between border-t pt-3" key={draft.id}>
                    <div><p className="font-semibold">{draft.patientName}</p><p className="text-sm text-slate-600">{draft.appointmentId ? 'Linked appointment' : draft.mode === 'edit' ? 'Unfinished visit edit' : 'Unscheduled consultation'} · saved by {draft.updatedByName || 'clinic account'}</p>
                        {draft.updatedAt?.toDate && <p className="text-xs text-slate-500">Saved {draft.updatedAt.toDate().toLocaleString()}</p>}</div>
                    <Link className="btn btn-secondary" to={resumePath(draft)}>Resume unfinished</Link></article>) : <p>No saved unfinished consultations.</p>}
            </section>
            <section className="space-y-6" aria-label="Completed visits"><h2 className="text-2xl font-bold text-slate-800">Completed visits</h2>
                {Object.keys(groupedVisits).length === 0 ? <p className="text-center py-8 text-slate-500">{searchTerm ? 'No completed visits match this search.' : 'No completed visits recorded.'}</p>
                    : Object.entries(groupedVisits).map(([date, items]) => <div key={date} className="space-y-4"><h3 className="text-xl font-semibold text-slate-600 border-b pb-2">{formatDate(date)}</h3>
                        <div className="grid gap-4">{items.map(visit => <button type="button" key={visit.id} onClick={() => navigate(`/patients/${visit.patientId}`)}
                            className="card p-6 flex flex-col md:flex-row text-left justify-between gap-4 hover:shadow-md transition-shadow border-l-4 border-l-transparent hover:border-l-primary">
                            <div className="space-y-2"><div className="flex items-center gap-2 text-slate-500 font-medium"><Calendar size={20} /><span>{formatDate(visit.date)}</span>{visit.time && <span>at {visit.time}</span>}</div>
                                <div className="flex items-center gap-2 text-xl font-bold text-slate-800"><User size={24} className="text-primary" />{visit.patientName}</div>
                                <div className="flex items-start gap-2 text-slate-600"><FileText size={20} className="mt-1 flex-shrink-0" /><div><p className="font-medium">{visit.diagnosis}</p>{visit.complaint && <p className="text-sm text-slate-500 line-clamp-1">Complaint: {visit.complaint}</p>}</div></div></div>
                            <div className="flex flex-col justify-between items-end"><span className="text-xl font-bold text-emerald-600">{formatCurrency(visit.cost)}</span><span className="text-primary text-sm mt-2">View details →</span></div>
                        </button>)}</div></div>)}
            </section>
        </>}
    </div>;
}

import { Link } from 'react-router-dom';
import { dispensingStatus } from '../utils/dispensing';

export default function DispensingStatus({ visit, dispensing }) {
    const status = dispensingStatus(visit, dispensing);
    const action = status.code === 'dispensed' ? 'Review or correct dispensing'
        : status.code === 'reversed' || status.code === 'not-dispensed' ? 'Review dispensing'
            : 'Record dispensing';
    return <section className="rounded-lg border border-slate-200 p-3 space-y-2" aria-label="Dispensing status">
        <p className="text-sm font-semibold">Dispensing</p>
        <p className="text-sm text-slate-700">{status.label}</p>
        <Link className="workflow-link text-sm" to={`/visits/${visit.id}/dispensing`}>{action}</Link>
    </section>;
}

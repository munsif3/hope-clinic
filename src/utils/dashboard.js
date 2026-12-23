import { dispensingStatus } from './dispensing.js';

const ACTIVE_APPOINTMENT_STATES = new Set(['booked', 'arrived', 'in_progress']);
const DISPENSING_ATTENTION_STATES = new Set(['pending', 'review-required']);

function dateTimeKey(item) {
    return `${item?.date || ''}T${item?.time || ''}`;
}

export function draftResumePath(draft) {
    const draftId = encodeURIComponent(draft.id);
    if (draft.mode === 'edit') return `/visits/${encodeURIComponent(draft.visitId)}/edit?draftId=${draftId}`;
    const params = new URLSearchParams({ patientId: draft.patientId, draftId: draft.id });
    if (draft.appointmentId) params.set('appointmentId', draft.appointmentId);
    if (draft.triggeringFollowupId) params.set('followupId', draft.triggeringFollowupId);
    return `/visits/new?${params.toString()}`;
}

export function dashboardSnapshot({
    appointments = [], drafts = [], inventory = [], visits = [], dispensings = [], followups = [], today,
}) {
    const dispensingByVisit = new Map(dispensings.map(item => [item.visitId || item.id, item]));
    const activeAppointments = appointments
        .filter(item => ACTIVE_APPOINTMENT_STATES.has(item.status))
        .sort((a, b) => {
            const priority = { in_progress: 0, arrived: 1, booked: 2 };
            return priority[a.status] - priority[b.status] || Number(a.startMinute || 0) - Number(b.startMinute || 0);
        });
    const todayVisits = visits.filter(item => item.date === today);
    const dispensingAttention = visits
        .map(visit => ({ visit, status: dispensingStatus(visit, dispensingByVisit.get(visit.id)) }))
        .filter(item => DISPENSING_ATTENTION_STATES.has(item.status.code))
        .sort((a, b) => dateTimeKey(b.visit).localeCompare(dateTimeKey(a.visit)));
    const lowStock = inventory
        .filter(item => Number(item.stock) <= Number(item.lowStockThreshold ?? 5))
        .sort((a, b) => Number(a.stock) - Number(b.stock) || String(a.name).localeCompare(String(b.name)));
    const dueReviews = followups.filter(item => item.date <= today).sort((a, b) => dateTimeKey(a).localeCompare(dateTimeKey(b)));

    return {
        activeAppointments,
        expected: activeAppointments.filter(item => item.status === 'booked').length,
        waiting: activeAppointments.filter(item => item.status === 'arrived').length,
        inProgress: activeAppointments.filter(item => item.status === 'in_progress').length,
        completed: appointments.filter(item => item.status === 'completed').length,
        drafts,
        dispensingAttention,
        lowStock,
        dueReviews,
        todayVisits,
        recordedTotal: todayVisits.reduce((sum, visit) => sum + Number(visit.cost || 0), 0),
    };
}

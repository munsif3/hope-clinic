import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardSnapshot, draftResumePath } from '../src/utils/dashboard.js';

test('dashboard puts active care before booked appointments and keeps operational counts distinct', () => {
    const summary = dashboardSnapshot({
        today: '2026-09-22',
        appointments: [
            { id: 'booked', status: 'booked', startMinute: 600 },
            { id: 'waiting', status: 'arrived', startMinute: 660 },
            { id: 'open', status: 'in_progress', startMinute: 720 },
            { id: 'done', status: 'completed', startMinute: 540 },
        ],
        followups: [{ id: 'due', date: '2026-09-22' }, { id: 'future', date: '2026-09-23' }],
    });

    assert.deepEqual(summary.activeAppointments.map(item => item.id), ['open', 'waiting', 'booked']);
    assert.deepEqual([summary.expected, summary.waiting, summary.inProgress, summary.completed], [1, 1, 1, 1]);
    assert.deepEqual(summary.dueReviews.map(item => item.id), ['due']);
});

test('dashboard excludes legacy dispensing while surfacing current pending and changed treatment', () => {
    const summary = dashboardSnapshot({
        today: '2026-09-22',
        visits: [
            { id: 'legacy', date: '2026-09-22', cost: 10, prescriptions: [{ name: 'Old' }] },
            { id: 'pending', date: '2026-09-22', cost: 20, dispensingWorkflowVersion: 1, clinicalRevision: 1, prescriptions: [{ name: 'Current' }] },
            { id: 'changed', date: '2026-09-21', dispensingWorkflowVersion: 1, clinicalRevision: 2, prescriptions: [{ name: 'Changed' }] },
        ],
        dispensings: [{ id: 'changed', visitId: 'changed', status: 'dispensed', clinicalRevision: 1 }],
        inventory: [
            { id: 'ok', name: 'Enough', stock: 8, lowStockThreshold: 5 },
            { id: 'low', name: 'Low', stock: 2, lowStockThreshold: 5 },
        ],
    });

    assert.deepEqual(summary.dispensingAttention.map(item => item.visit.id), ['pending', 'changed']);
    assert.deepEqual(summary.lowStock.map(item => item.id), ['low']);
    assert.equal(summary.recordedTotal, 30);
});

test('draft resume route preserves visit, patient, appointment and follow-up identity', () => {
    assert.equal(draftResumePath({ id: 'draft/one', mode: 'edit', visitId: 'visit one' }), '/visits/visit%20one/edit?draftId=draft%2Fone');
    assert.equal(
        draftResumePath({ id: 'draft-one', mode: 'new', patientId: 'patient-one', appointmentId: 'appointment-one', triggeringFollowupId: 'follow-one' }),
        '/visits/new?patientId=patient-one&draftId=draft-one&appointmentId=appointment-one&followupId=follow-one',
    );
});

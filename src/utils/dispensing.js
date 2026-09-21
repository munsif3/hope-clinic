function positiveQuantity(value) {
    const quantity = Number(value);
    return Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
}

export function normalizedDispensingItems(items = []) {
    return items.flatMap((item, index) => {
        const quantity = positiveQuantity(item?.quantity);
        if (!quantity) return [];
        return [{
            prescriptionIndex: Number.isInteger(item.prescriptionIndex) ? item.prescriptionIndex : index,
            medicineName: String(item.medicineName || item.name || '').trim(),
            inventoryId: String(item.inventoryId || ''), quantity,
        }];
    });
}

export function plannedDispensingItems(visit) {
    return normalizedDispensingItems((Array.isArray(visit?.prescriptions) ? visit.prescriptions : []).map((item, prescriptionIndex) => ({
        prescriptionIndex, medicineName: item.name, inventoryId: item.inventoryId, quantity: item.quantity,
    })));
}

export function dispensingStatus(visit, dispensing) {
    const prescriptions = Array.isArray(visit?.prescriptions) ? visit.prescriptions : [];
    if (!dispensing && (!visit?.dispensingWorkflowVersion || visit.dispensingLegacyBaseline)) return { code: 'legacy', label: 'Legacy record · dispensing not recorded separately' };
    if (!dispensing) return prescriptions.length
        ? { code: 'pending', label: 'Pending · dispensing not recorded' }
        : { code: 'not-required', label: 'No medicines to dispense' };
    if (Number(dispensing.clinicalRevision || 0) !== Number(visit.clinicalRevision || 0)) {
        return { code: 'review-required', label: 'Review required · treatment changed after dispensing' };
    }
    if (dispensing.status === 'dispensed') return { code: 'dispensed', label: 'Dispensed · stock recorded' };
    if (dispensing.status === 'reversed') return { code: 'reversed', label: 'Reversed · stock restored' };
    if (dispensing.status === 'not_dispensed') return { code: 'not-dispensed', label: 'Not dispensed by clinic' };
    return { code: 'pending', label: 'Pending · dispensing not recorded' };
}

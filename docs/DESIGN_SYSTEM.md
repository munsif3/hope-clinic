# Hope Clinic interface direction

## Product idea

Hope Clinic is a **calm clinical workspace** for one doctor. The interface should help the doctor see what needs attention, record care without distraction, and recover unfinished work safely. It is not a generic analytics dashboard.

## Hierarchy

- Daily care is primary: **Today, Patients, Follow-ups**.
- Clinic records are secondary: **Consultations, Medicines, Overview**.
- Each task area has one dominant action. Secondary and destructive actions remain visually quieter.
- Status is always expressed with words; colour only reinforces meaning.

## Visual rules

- Use neutral backgrounds and white working surfaces with restrained borders.
- Teal is the single action and focus colour. Amber, red, green and blue are reserved for meaningful status.
- Use 44 px minimum heights for important controls, visible labels and predictable focus states.
- Prefer compact rows for schedules and history. Avoid decorative gradients, lift animations and unnecessary containers.
- Use the shared `page-*`, `surface`, `workflow-*`, `btn`, `input`, status and empty-state classes before adding page-specific styling.

## Dashboard contract

The overview answers three questions in order:

1. What is happening now?
2. What still needs attention?
3. What care was recorded today?

Appointments, unfinished consultations, dispensing tasks, due reviews and low stock are operational signals. Recorded charges are secondary and explicitly are not a cash reconciliation. Legacy visits are never presented as pending dispensing simply because they predate the separate dispensing workflow.

## Responsive behavior

- Laptop: compact grouped sidebar and a single document scroll.
- Phone: Today, Patients and Follow-ups remain visible; secondary destinations live in the menu.
- Long patient and medicine names must wrap or truncate deliberately without creating page-level horizontal scrolling.
- Print routes hide the application shell and retain the existing clinical print layout.

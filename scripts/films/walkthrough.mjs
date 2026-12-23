// Film 1 — "A Day at Hope Clinic": the complete guide, told as one clinic day.
// Each beat pairs one narration clip with the real actions on screen.
import { addDays } from './world.mjs';

export const CHAPTERS = [
    { time: '08:45', title: 'Before the first patient', blurb: 'Sign in and read the day at a glance.' },
    { time: '09:00', title: 'Shaping the clinic day', blurb: 'Dates, clinic hours and sessions that follow your real working day.' },
    { time: '09:15', title: 'Bookings, walk-ins and new patients', blurb: 'Register safely, book real free time, and handle changes of plan.' },
    { time: '09:30', title: 'Finding the right patient', blurb: 'Search, confirm identity, and read the whole record.' },
    { time: '09:40', title: 'The consultation', blurb: 'Safety context, notes, treatment, investigations, return plan and fees.' },
    { time: '10:20', title: 'When care is interrupted', blurb: 'Save unfinished, resume anywhere, then review and finish.' },
    { time: '10:45', title: 'Handouts and dispensing', blurb: 'A clean printout, and stock recorded as a separate, careful step.' },
    { time: '14:00', title: 'Reviews and records', blurb: 'Follow-ups, unfinished work, completed visits and edits.' },
    { time: '16:30', title: 'Medicines and stock', blurb: 'Low stock, expiry, deliveries and new items.' },
    { time: '18:00', title: 'Anywhere, any connection', blurb: 'Your phone, a dropped connection, and app updates.' },
    { time: '19:00', title: 'Closing the day', blurb: 'A last check, and sign out.' },
];

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const ARC = { x0: 90, y0: 676, cx: 640, cy: 300, x1: 1190, y1: 676 };
const arcPoint = t => ({ x: (1 - t) ** 2 * ARC.x0 + 2 * (1 - t) * t * ARC.cx + t ** 2 * ARC.x1, y: (1 - t) ** 2 * ARC.y0 + 2 * (1 - t) * t * ARC.cy + t ** 2 * ARC.y1 });
const samples = Array.from({ length: 401 }, (_, i) => arcPoint(i / 400));
const lengths = samples.reduce((acc, p, i) => (acc.push(i ? acc[i - 1] + Math.hypot(p.x - samples[i - 1].x, p.y - samples[i - 1].y) : 0), acc), []);
const dayFraction = time => Math.min(1, Math.max(0, (minutes(time) - 7 * 60) / (13 * 60)));
function pointAtFraction(fraction) {
    const target = fraction * lengths.at(-1), index = Math.max(0, lengths.findIndex(length => length >= target));
    return samples[index];
}

function sky(time) {
    const m = minutes(time);
    if (m < 9 * 60) return 'linear-gradient(180deg,#fbecd4 0%,#f7efe2 55%,#efe4cc 100%)';
    if (m < 12 * 60) return 'linear-gradient(180deg,#f5f2e8 0%,#eaf1ea 100%)';
    if (m < 16 * 60) return 'linear-gradient(180deg,#eef4f0 0%,#dcebe5 100%)';
    if (m < 18 * 60) return 'linear-gradient(180deg,#f8ecdc 0%,#f0d3b6 100%)';
    return 'linear-gradient(180deg,#ecdcd5 0%,#cdbcd0 100%)';
}

function arcSvg(activeIndex) {
    const path = `M ${ARC.x0} ${ARC.y0} Q ${ARC.cx} ${ARC.cy} ${ARC.x1} ${ARC.y1}`;
    const dots = CHAPTERS.map((chapter, index) => {
        const p = pointAtFraction(dayFraction(chapter.time));
        return `<circle cx="${p.x}" cy="${p.y}" r="${index === activeIndex ? 0 : 4.5}" fill="${index < activeIndex ? '#0f766e' : 'rgba(18,48,46,.28)'}"/>`;
    }).join('');
    const hours = [8, 10, 12, 14, 16, 18].map(h => {
        const x = ARC.x0 + (ARC.x1 - ARC.x0) * ((h - 7) / 13);
        return `<text x="${x}" y="${ARC.y0 + 26}" text-anchor="middle" font-family="Segoe UI" font-size="11" fill="rgba(18,48,46,.45)" letter-spacing="1">${h > 12 ? h - 12 + ' PM' : h + (h === 12 ? ' PM' : ' AM')}</text>`;
    }).join('');
    return `<svg viewBox="0 0 1280 720" preserveAspectRatio="none"><line x1="40" x2="1240" y1="${ARC.y0}" y2="${ARC.y0}" stroke="rgba(18,48,46,.18)"/>
        <path d="${path}" fill="none" stroke="rgba(18,48,46,.22)" stroke-width="1.5" stroke-dasharray="3 7"/>${dots}${hours}</svg>
        <div id="film-sun" style="position:absolute;left:0;top:0;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:radial-gradient(circle at 38% 35%,#ffe6a6,#f7ae3e 70%);box-shadow:0 0 50px 14px rgba(247,174,62,.45);offset-path:path('${path}');offset-rotate:0deg;transition:offset-distance 2.4s cubic-bezier(.45,.05,.25,1)"></div>`;
}

export function chapterCard(index) {
    const chapter = CHAPTERS[index];
    const html = `${arcSvg(index)}<div class="copy"><div class="kicker rise">Chapter ${index + 1} of ${CHAPTERS.length}</div>
        <div class="clock rise d1">${chapter.time}</div><h1 class="rise d2">${chapter.title}</h1><p class="rise d3">${chapter.blurb}</p></div>`;
    const from = index ? dayFraction(CHAPTERS[index - 1].time) : 0;
    return { html, sky: sky(chapter.time), from: from * 100, to: dayFraction(chapter.time) * 100 };
}

export function openingCard() {
    const agenda = CHAPTERS.map(c => `<li><b>${c.time}</b><span>${c.title}</span></li>`).join('');
    const html = `${arcSvg(-1)}<div class="copy"><div class="kicker rise">Hope Clinic · the complete guide</div>
        <h1 class="rise d1" style="font-size:66px;margin-top:22px">A day at<br>Hope Clinic</h1>
        <p class="rise d2">Every feature of your clinical workspace, shown the way you will use it: from the first sign-in to closing the day.</p></div>
        <ul class="agenda rise d3">${agenda}</ul>`;
    return { html, sky: sky('08:00'), from: 0, to: 3 };
}

export function closingCard() {
    const steps = ['Sign in and open Today', 'Set your clinic hours', 'Find or register the patient', 'Book, or add a walk-in', 'Consult · Save unfinished if interrupted', 'Review & finish', 'Record dispensing · print', 'Sign out']
        .map((step, i) => `<div class="rise d${Math.min(3, 1 + Math.floor(i / 3))}"><i>${i + 1}</i>${step}</div>`).join('');
    const html = `<div class="copy"><div class="kicker rise">Your daily rhythm</div><h1 class="rise d1" style="font-size:60px;margin-top:18px">Care first.<br>Admin second.</h1>
        <p class="rise d2">Everything else in Hope Clinic is there the moment you need it.</p></div><div class="steps">${steps}</div>`;
    return { html, sky: 'linear-gradient(180deg,#efe3dc 0%,#d9cad8 100%)', from: 100, to: 100 };
}

const PHONE_STAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;height:100vh;overflow:hidden;background:linear-gradient(135deg,#f2ebe0,#dfe9e4);font-family:"Segoe UI",sans-serif;color:#12302e}
.phone{position:absolute;left:150px;top:24px;width:342px;height:672px;border-radius:46px;background:#0d1f22;box-shadow:0 40px 80px rgba(13,31,34,.35),inset 0 0 0 2px #2c4447}
.phone iframe{position:absolute;left:14px;top:14px;width:375px;height:750px;border:0;border-radius:34px;transform:scale(.8384);transform-origin:0 0;background:#fff}
.notch{position:absolute;left:50%;top:22px;width:92px;height:22px;margin-left:-46px;border-radius:12px;background:#0d1f22;z-index:2}
.copy{position:absolute;left:600px;top:170px;max-width:560px}
.copy small{font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;opacity:.7}
.copy h1{font-family:Georgia,serif;font-weight:400;font-size:54px;line-height:1.06;margin:14px 0 16px}
.copy p{font-size:19px;line-height:1.55;opacity:.82;margin:0}
</style></head><body><div class="phone"><div class="notch"></div><iframe id="phone" src="/today"></iframe></div>
<div class="copy"><small>On your phone</small><h1>Your clinic,<br>in your pocket.</h1><p>The same records, laid out for a small screen. Install it to your home screen like any app.</p></div></body></html>`;

// ------------------------------------------------------------------ script

export function screenplay({ page, context, today }) {
    const nav = name => page.getByRole('navigation', { name: 'Clinic navigation' }).getByRole('link', { name, exact: true });
    const row = name => page.locator('article.agenda-row').filter({ hasText: name });
    const summary = text => page.locator('summary').filter({ hasText: text });
    const button = (name, exact = true) => page.getByRole('button', { name, exact });
    const link = (name, exact = true) => page.getByRole('link', { name, exact });
    const medication = i => page.getByLabel('Medication', { exact: true }).nth(i);
    const phone = page.frameLocator('#phone');
    const toast = text => page.getByText(text, { exact: false }).first().waitFor();

    return [
        { opening: true, id: 'open', say: 'Welcome to Hope Clinic. This is your complete guide, told as one clinic day, from the first sign-in to closing up in the evening. Every patient and record you will see is fictional.' },

        // 1 ------------------------------------------------------------------
        { card: 0, id: 'c1', say: 'It is a quarter to nine. Before the first patient arrives, let us open the clinic.' },
        { id: 'login', say: 'Sign in with your approved clinic account. You stay signed in on this computer until you choose Sign out, and every patient page stays protected behind this door.',
            run: async f => {
                await f.type(page.getByLabel('Email Address'), f.credentials.email, { delay: 28 });
                await f.type(page.getByLabel('Password'), f.credentials.password, { delay: 28 });
                await f.click(button('Log In'));
                await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
                await f.click(nav('Overview'));
                await page.getByRole('heading', { name: /Good day/ }).waitFor();
            } },
        { id: 'ov1', say: 'Overview greets you by name, with today\'s date. Think of it as your morning briefing, not a wall of charts.',
            run: async f => { await f.spot(page.locator('.page-header'), 'Your morning briefing'); } },
        { id: 'ov2', say: 'Three quick actions sit at the top: open Today, find a patient, or start a new consultation straight away.',
            run: async f => { await f.spot(page.locator('.dashboard-command-actions'), 'Quick actions'); } },
        { id: 'ov3', say: 'Today\'s flow counts who is expected, who is waiting, who is with you, and who is done. The next appointments are listed underneath.',
            run: async f => { await f.spot(page.locator('.dashboard-flow'), 'Today\'s flow'); } },
        { id: 'ov4', say: 'Needs attention is your list before the day ends: an unfinished consultation, medicines waiting to be dispensed, reviews that are due, and stock running low. Each card takes you straight to the work.',
            run: async f => { await f.spot(page.locator('.attention-grid'), 'Needs attention'); } },
        { id: 'ov5', say: 'Further down, unfinished consultations can be resumed in one click, and Completed care shows today\'s visits and recorded charges. That figure is what was written on the records, not a cash count.',
            speak: 'Further down, unfinished consultations can be resumed in one click, and Completed care shows today\'s visits and recorded charges. That figure is what was written on the records, not a cash count.',
            run: async f => { await f.spot(page.locator('.dashboard-lower-grid'), 'Recovery and completed care'); } },

        // 2 ------------------------------------------------------------------
        { card: 1, id: 'c2', say: 'Nine o\'clock. Today is where the clinic day runs.' },
        { id: 'td1', say: 'Pick any date to look ahead or back. Here is tomorrow, still empty. One tap on the Today button brings you home.',
            run: async f => {
                await f.unspot(); await f.click(nav('Today'));
                await f.spot(page.locator('.schedule-toolbar'), 'Clinic date');
                await f.click(page.getByLabel('Clinic date'), { after: 100 });
                await page.getByLabel('Clinic date').fill(addDays(today, 1));
                await f.hold(1.6);
                await f.click(button('Today'));
            } },
        { id: 'td2', say: 'The agenda lists every appointment with its time, length and status. Each name opens the patient\'s record.',
            run: async f => { await f.spot(page.getByRole('region', { name: 'Appointment agenda' }), 'The day\'s agenda'); } },
        { id: 'hr1', say: 'Clinic hours are yours to set, day by day. This morning\'s session runs from nine until one. Suggested hours are offered, but nothing opens by itself.',
            run: async f => {
                await f.unspot(); await f.click(summary('Clinic hours'));
                await f.spot(page.locator('details').filter({ has: summary('Clinic hours') }), 'Clinic hours for this date');
            } },
        { id: 'hr2', say: 'Working this afternoon too? Choose the afternoon hours, adjust the times if you like, and open the session. Bookings can use it straight away.',
            run: async f => {
                await f.unspot();
                await f.click(button('Use afternoon hours'));
                await f.spot(page.getByLabel('Closing time'));
                await f.click(button('Open session'));
                await page.getByText('14:00–19:00 · Open for bookings').waitFor();
                await f.spot(page.getByText('14:00–19:00 · Open for bookings'), 'Afternoon session open');
            } },
        { id: 'hr3', say: 'Need to stop new bookings, perhaps for an emergency? Close the session. Patients already booked keep their times until you move or cancel them. Reopening is just as easy.',
            run: async f => {
                const afternoon = () => page.locator('details div.flex.flex-wrap').filter({ hasText: '14:00–19:00' });
                await f.unspot();
                await f.click(afternoon().getByRole('button', { name: 'Close session' }));
                await page.getByText('14:00–19:00 · Closed to new bookings').waitFor();
                await f.spot(afternoon(), 'Closed to new bookings');
                await f.hold(2.2);
                await f.click(afternoon().getByRole('button', { name: 'Reopen session' }));
                await page.getByText('14:00–19:00 · Open for bookings').waitFor();
                await f.unspot(); await summary('Clinic hours').click(); await f.scrollTop();
            } },

        // 3 ------------------------------------------------------------------
        { card: 2, id: 'c3', say: 'A quarter past nine, and the phone is ringing.' },
        { id: 'bk1', say: 'To book, choose Book appointment. Pick the date, and the length: thirty, forty five or sixty minutes.',
            run: async f => {
                await f.click(button('Book appointment'));
                const booking = page.getByRole('region', { name: 'Book an appointment' });
                await f.spot(booking.getByLabel('Appointment length'), 'Appointment length');
                await f.choose(booking.getByLabel('Appointment length'), '45');
                await f.hold(0.8);
                await booking.getByLabel('Appointment length').selectOption('30');
            } },
        { id: 'bk2', say: 'Search for the patient. If there is no match, like Sanduni here, register her without leaving the booking.',
            run: async f => {
                const booking = page.getByRole('region', { name: 'Book an appointment' });
                await f.unspot();
                await f.type(booking.getByLabel('Find a patient'), 'Sanduni');
                await f.spot(booking.getByRole('link', { name: 'Register & book appointment' }), 'No match? Register here');
            } },
        { id: 'rg1', say: 'Start with identity. Notice the warning: this phone number already belongs to Kavindi and Nuwan Perera. Families often share a phone, so the app asks you to check before creating a separate record.',
            run: async f => {
                await f.unspot();
                await f.click(link('Register & book appointment'));
                await page.getByRole('heading', { name: 'Register a patient' }).waitFor();
                await f.type(page.getByLabel('Full name'), 'Sanduni Perera');
                await f.type(page.getByLabel('Age'), '31');
                await f.choose(page.getByLabel('Gender'), 'Female');
                await f.type(page.getByLabel('Contact number'), '0712000451');
                await f.spot(page.locator('.duplicate-notice'), 'Possible matching records');
            } },
        { id: 'rg2', say: 'Confirm she is a different person, then record her allergies. An empty allergy list never means no known allergies. It simply means none were recorded.',
            run: async f => {
                await f.unspot();
                await f.click(page.locator('.duplicate-notice').getByRole('checkbox'));
                await f.click(button('Add Item').first());
                await f.type(page.getByPlaceholder('Allergen'), 'Latex');
                await f.type(page.getByPlaceholder('Reaction and relevant details'), 'Skin irritation with gloves');
                await f.spot(page.getByPlaceholder('Allergen').locator('xpath=ancestor::section[1]'), 'Allergies');
            } },
        { id: 'rg3', say: 'Address, past history, ongoing medicines and family history are here when you need them, and can be completed later, during care.',
            run: async f => {
                await f.unspot();
                await f.click(summary('Address (optional)'));
                await f.click(summary('Other medical history (optional)'));
                await f.spot(page.locator('details').filter({ has: summary('Other medical history') }), 'Optional history');
            } },
        { id: 'rg4', say: 'Save and book returns you to the schedule with Sanduni selected. Only genuinely free times are offered. Choose one and confirm. Nothing is reserved until you do.',
            run: async f => {
                await f.unspot();
                await f.click(button('Save & book appointment'));
                const booking = page.getByRole('region', { name: 'Book an appointment' });
                await booking.getByText('Sanduni Perera').waitFor();
                await f.spot(booking.locator('.booking-times'), 'Only free times');
                await f.click(booking.getByRole('radio', { name: '14:30–15:00' }));
                await f.unspot();
                await f.click(booking.getByRole('button', { name: 'Confirm appointment' }));
                await toast('Appointment confirmed');
            } },
        { id: 'wk1', say: 'A walk-in? Add walk-in fits them into real free time today, and marks them as waiting straight away.',
            run: async f => {
                await f.click(button('Add walk-in'));
                const booking = page.getByRole('region', { name: 'Book an appointment' });
                await f.type(booking.getByLabel('Find a patient'), 'Nuwan');
                await f.click(booking.locator('button.patient-choice', { hasText: 'Nuwan Perera' }));
                await f.click(booking.getByRole('radio').first());
                await f.click(booking.getByRole('button', { name: 'Confirm appointment' }));
                await toast('Appointment confirmed');
                await f.spot(row('Nuwan Perera'), 'Walk-in · waiting');
            } },
        { id: 'rs1', say: 'Plans change. Reschedule uses the same free-time picker. The old time is released only once the new one is confirmed.',
            run: async f => {
                await f.unspot();
                await f.click(row('Ruwan Fernando').getByRole('button', { name: 'Reschedule' }));
                const panel = page.getByRole('region', { name: 'Reschedule appointment' });
                await f.click(panel.getByRole('radio', { name: '14:00–14:30' }));
                await f.click(panel.getByRole('button', { name: 'Confirm new time' }));
                await toast('Appointment confirmed');
                await f.spot(row('Ruwan Fernando'), 'Moved to 14:00');
            } },
        { id: 'ca1', say: 'Under Other actions you can cancel, or mark someone as did not attend. Ayesha\'s mother has called to cancel, so her time is released for someone else.',
            run: async f => {
                await f.unspot();
                await f.click(row('Ayesha Rahman').locator('summary', { hasText: 'Other actions' }));
                await f.spot(row('Ayesha Rahman').locator('details'), 'Cancel · Did not attend');
                await f.hold(1.5);
                await f.click(row('Ayesha Rahman').getByRole('button', { name: 'Cancel appointment' }));
                await toast('Appointment updated');
            } },
        { id: 'ca2', say: 'Completed, cancelled and missed appointments fold away here, so the agenda only shows who is still to come.',
            run: async f => {
                await f.unspot();
                await f.click(summary('Completed and closed appointments'));
                await f.spot(page.locator('details').filter({ has: summary('Completed and closed appointments') }), 'Closed appointments');
                await f.hold(1.2);
                await summary('Completed and closed appointments').click();
            } },

        // 4 ------------------------------------------------------------------
        { card: 3, id: 'c4', say: 'Half past nine. Before anyone is seen, make sure it is the right patient.' },
        { id: 'pt1', say: 'Patients is your directory. Search by name, phone number or record ID. Typing part of a number already narrows the list to one family.',
            run: async f => {
                await f.unspot(); await f.click(nav('Patients'));
                await f.type(page.getByLabel('Search patients'), '07120');
                await f.spot(page.getByRole('region', { name: 'Patient results' }), 'Matching patients');
            } },
        { id: 'pt2', say: 'Every patient also has a unique record ID, tucked away until you need it. It helps when two people share a name.',
            run: async f => {
                await f.unspot();
                await f.type(page.getByLabel('Search patients'), 'Malini');
                await f.click(summary('Record ID').first());
                await f.spot(page.locator('article.patient-directory-row').first(), 'Name, age, sex, contact and ID');
            } },
        { id: 'pt3', say: 'The record opens with safety first. Malini\'s penicillin allergy is impossible to miss.',
            run: async f => {
                await f.unspot();
                await f.click(link('Open record'));
                await f.spot(page.getByRole('region', { name: 'Recorded allergies' }), 'Allergies, always first');
            } },
        { id: 'pt4', say: 'Her open appointments are listed, with a shortcut to that clinic day, and Book a return for her next visit.',
            run: async f => { await f.spot(page.getByRole('region', { name: 'Patient appointments' }), 'Appointments'); } },
        { id: 'pt5', say: 'Her personal details and history, conditions, ongoing medicines, family history and allergies, open with one click.',
            run: async f => {
                await f.unspot();
                await f.click(summary('Patient information & medical history'));
                await f.spot(page.locator('details').filter({ has: summary('Patient information & medical history') }), 'Medical history');
            } },
        { id: 'pt6', say: 'Visit history shows every consultation, newest first: treatment, dispensing status, instructions and the planned return, with quick buttons to print or edit.',
            run: async f => {
                await f.unspot(); await summary('Patient information & medical history').click();
                await f.spot(page.locator('.card.border-l-teal-600').first(), 'Latest visit');
            } },
        { id: 'pt7', say: 'Edit profile keeps her details up to date. If someone else changed the record in the meantime, the app stops and asks you to review, rather than overwrite.',
            run: async f => {
                await f.unspot(); await f.scrollTop();
                await f.click(link('Edit Profile'));
                await page.getByRole('heading', { name: 'Edit patient' }).waitFor();
                await f.spot(page.locator('form fieldset'), 'Edit patient');
                await f.hold(2);
                await f.unspot();
                await f.click(link('Back'));
            } },

        // 5 ------------------------------------------------------------------
        { card: 4, id: 'c5', say: 'Twenty to ten. Malini is here.' },
        { id: 'cs1', say: 'Mark arrived moves her to Waiting, and the counts update on every signed-in clinic screen.',
            run: async f => {
                await f.click(nav('Today'));
                await f.click(row('Malini Jayasuriya').getByRole('button', { name: 'Mark arrived' }));
                await row('Malini Jayasuriya').getByText('Waiting').waitFor();
                await f.spot(page.locator('.today-counts'), 'One waiting');
            } },
        { id: 'cs2', say: 'Start consultation opens her encounter, linked to this appointment.',
            run: async f => {
                await f.unspot();
                await f.click(row('Malini Jayasuriya').getByRole('button', { name: 'Start consultation' }));
                await page.getByRole('heading', { name: 'Malini Jayasuriya' }).waitFor();
                await f.spot(page.locator('p.workflow-panel', { hasText: 'Linked to the appointment' }), 'Linked to today\'s appointment');
            } },
        { id: 'cs3', say: 'Her allergies stay pinned above the notes for as long as you are working.',
            run: async f => { await f.spot(page.getByRole('region', { name: 'Recorded allergies' }), 'Allergies stay in view'); } },
        { id: 'cs4', say: 'On the right is her context: the last consultation, with its diagnosis, treatment and advice, and the private notes from that visit.',
            run: async f => { await f.spot(page.locator('.consultation-context'), 'Patient context'); } },
        { id: 'cs5', say: 'Her relevant history is only a click away.',
            run: async f => {
                await f.unspot(); await f.click(page.locator('.consultation-context summary', { hasText: 'Relevant medical history' }));
                await f.spot(page.locator('.consultation-context details').filter({ hasText: 'Relevant medical history' }), 'Relevant history');
                await f.hold(1.2);
                await page.locator('.consultation-context summary', { hasText: 'Relevant medical history' }).click();
            } },
        { id: 'cs6', say: 'The visit date and time are filled in for you. Open them only if something needs correcting.',
            run: async f => {
                await f.unspot(); await f.scrollTop();
                await f.click(summary('Visit date and time'));
                await f.spot(page.locator('details').filter({ has: summary('Visit date and time') }), 'Date and time');
                await f.hold(0.8);
                await summary('Visit date and time').click();
            } },
        { id: 'cs7', say: 'Record the chief complaint and your diagnosis. The diagnosis is the one thing required to complete a visit.',
            run: async f => {
                await f.unspot();
                await f.type(page.locator('#complaint'), 'Blood pressure follow-up. Dizziness on standing has settled.');
                await f.type(page.locator('#diagnosis'), 'Hypertension and type 2 diabetes, improving');
            } },
        { id: 'cs8', say: 'Private clinical notes stay in the record and are never printed. You can also dictate them in English, when your browser allows the microphone.',
            run: async f => {
                await f.click(summary('Private clinical notes'));
                await f.type(page.locator('#notes'), 'Home readings averaging 128 over 78. No postural symptoms this fortnight.', { delay: 30 });
                await f.spot(button('Dictate notes (English)'), 'Dictation');
            } },
        { id: 'cs9', say: 'Continuing the same medicines? Review last visit\'s treatment for reuse. Tick what continues, and add it. Old quantities and stock links are cleared on purpose, so every line is checked afresh.',
            run: async f => {
                await f.unspot();
                const context = page.locator('.consultation-context');
                await f.click(context.locator('summary', { hasText: 'Review treatment for reuse' }));
                await f.click(context.getByRole('checkbox', { name: 'Metformin 500 mg' }));
                await f.click(context.getByRole('checkbox', { name: 'Amlodipine 5 mg' }));
                await f.click(context.getByRole('button', { name: 'Add selected for review' }));
                await f.spot(page.locator('.prescription-fields').first(), 'Reused for review');
            } },
        { id: 'cs10', say: 'Focus a medicine name to see matching stock, with how much is on the shelf, and choose the right item. Then set the planned quantity.',
            run: async f => {
                await f.unspot();
                for (const [index, name, quantity] of [[0, 'Metformin 500 mg', '56'], [1, 'Amlodipine 5 mg', '28']]) {
                    await f.click(medication(index));
                    const suggestion = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
                    if (index === 0) await f.spot(suggestion, 'Shelf stock');
                    await f.click(suggestion);
                    if (index === 0) await f.unspot();
                    await f.type(page.getByLabel('Medicine quantity').nth(index), quantity);
                }
            } },
        { id: 'cs11', say: 'Something new that is not in stock yet? Type it, and add it to your medicines right here, without leaving the consultation.',
            run: async f => {
                await f.click(button('Add Prescription'));
                await f.type(medication(2), 'Vitamin D3 1000 IU');
                await f.click(page.getByRole('button', { name: 'Add "Vitamin D3 1000 IU" to Inventory' }));
                await f.spot(page.getByRole('heading', { name: 'Add New Medicine' }).locator('xpath=../..'), 'Quick add to stock');
            } },
        { id: 'cs12', say: 'Enter the opening stock and price, add it, and it is linked to this prescription. Then complete the dose, frequency, duration and directions. Every line needs a dose, frequency and duration before review.',
            run: async f => {
                await f.type(page.locator('input[name="stock"]'), '60');
                await f.type(page.locator('input[name="unit"]'), 'capsules');
                await f.type(page.locator('input[name="sellingPrice"]'), '20');
                await f.type(page.locator('input[name="cost"]'), '12');
                await f.unspot();
                await f.click(button('Add Medicine'));
                await toast('Medicine added to inventory');
                await f.type(page.getByLabel('Medicine quantity').nth(2), '56');
                await f.type(page.getByLabel('Dosage', { exact: true }).nth(2), '1000 IU');
                await f.type(page.getByLabel('Frequency', { exact: true }).nth(2), 'Once daily');
                await f.type(page.getByLabel('Duration', { exact: true }).nth(2), '8 weeks');
                await f.type(page.getByLabel('Notes / Instructions', { exact: true }).nth(2), 'With a meal');
            } },
        { id: 'cs13', say: 'Instructions for the patient are printed on her handout, so write them in plain words, for her.',
            run: async f => {
                await f.type(page.locator('#patientInstructions'), 'Continue your medicines. Keep a home blood pressure diary and bring it next time.', { delay: 28 });
                await f.spot(page.locator('#patientInstructions'), 'Printed for the patient');
            } },
        { id: 'cs14', say: 'Investigations are listed separately, one test on each line.',
            speak: 'Investigations are listed separately, one test on each line.',
            run: async f => {
                await f.unspot();
                await f.click(summary('Investigations / labs'));
                await f.click(button('Add Investigation'));
                await f.type(page.getByPlaceholder('e.g. CBC, X-Ray Chest').nth(0), 'HbA1c');
                await f.click(button('Add Investigation'));
                await f.type(page.getByPlaceholder('e.g. CBC, X-Ray Chest').nth(1), 'Lipid profile');
            } },
        { id: 'cs15', say: 'Set a return date and, if she asks, a preferred time. This creates a review reminder in Follow-ups. It does not reserve a slot. Book that on Today when she is ready.',
            run: async f => {
                await f.click(summary('Follow-up date and time'));
                await f.click(page.locator('#nextVisitDate'), { after: 80 });
                await page.locator('#nextVisitDate').fill(addDays(today, 28));
                await f.click(page.locator('#nextVisitTime'), { after: 80 });
                await page.locator('#nextVisitTime').fill('10:00');
                await f.spot(page.locator('details').filter({ has: summary('Follow-up date and time') }), 'A reminder, not a booking');
            } },
        { id: 'cs16', say: 'Record the consultation and medicine fees. The total updates as you type.',
            run: async f => {
                await f.unspot();
                await f.click(summary('Fees'));
                await f.type(page.locator('#consultationFee'), '2500');
                await f.type(page.locator('#medicineFee'), '1650');
                await f.spot(summary('Fees'), 'Running total');
            } },
        { id: 'cs17', say: 'Down here, the status line always tells you where your work is. Right now it is only safe in this browser tab.',
            run: async f => {
                await f.unspot();
                await f.click(page.locator('.consultation-actions summary', { hasText: 'About saving' }));
                await f.spot(page.locator('.consultation-actions'), 'Where your work is saved');
            } },

        // 6 ------------------------------------------------------------------
        { card: 5, id: 'c6', say: 'Twenty past ten. An urgent call pulls you away.' },
        { id: 'in1', say: 'Choose Save unfinished. The consultation is stored safely in the clinic\'s records. It is not a completed visit, and nothing is taken from stock. Assistant accounts can save unfinished work too, but only you can complete it.',
            run: async f => {
                await f.click(button('Save unfinished'));
                await toast('Unfinished consultation saved');
                await f.spot(page.locator('.consultation-actions [role="status"]'), 'Saved to the clinic');
            } },
        { id: 'in2', say: 'On Today, Malini shows as in consultation. You can resume on this laptop or on any signed-in clinic browser, or return her to waiting.',
            run: async f => {
                await f.unspot(); await f.scrollTop();
                await f.click(link('Return to Today'));
                await f.spot(row('Malini Jayasuriya'), 'In consultation');
            } },
        { id: 'in3', say: 'When you are ready, the saved draft is waiting, with who saved it last. Resume it, or discard it if it is no longer needed.',
            run: async f => {
                await f.unspot();
                await f.click(row('Malini Jayasuriya').getByRole('button', { name: 'Resume consultation' }));
                await button('Resume saved draft').waitFor();
                await f.spot(page.locator('section[role="status"]').filter({ hasText: 'Saved unfinished consultation found' }), 'Saved draft found');
            } },
        { id: 'in4', say: 'Everything is back, exactly as you left it. And if two people edit the same draft, the app warns you rather than silently overwriting.',
            run: async f => {
                await f.unspot();
                await f.click(button('Resume saved draft'));
                await page.locator('#diagnosis').waitFor();
                await f.scrollBy(520, 1400);
                await f.scrollBy(-520, 1000);
            } },
        { id: 'in5', say: 'Review and finish opens a final summary: the patient, the diagnosis, every medicine with its directions, the instructions, return plan and fees.',
            run: async f => {
                await f.click(button('Review & finish'));
                await f.spot(page.getByRole('dialog', { name: 'Review consultation' }), 'Final clinical review');
            } },
        { id: 'in6', say: 'Confirm that you have reviewed the medicines and quantities. Completing saves her treatment. Stock is still untouched.',
            run: async f => {
                const dialog = page.getByRole('dialog', { name: 'Review consultation' });
                await f.unspot();
                await dialog.getByRole('checkbox').scrollIntoViewIfNeeded();
                await f.click(dialog.getByRole('checkbox'));
                await f.spot(dialog.getByRole('button', { name: 'Complete clinical visit' }));
            } },
        { id: 'in7', say: 'Done. The visit is saved, her appointment is closed on Today, and her review reminder is set.',
            run: async f => {
                await f.unspot();
                await f.click(page.getByRole('dialog', { name: 'Review consultation' }).getByRole('button', { name: 'Complete clinical visit' }));
                f.sound('chime', 0.18);
                await page.getByRole('heading', { name: 'Visit History' }).waitFor();
                await toast('Clinical visit completed');
            } },

        // 7 ------------------------------------------------------------------
        { card: 6, id: 'c7', say: 'A quarter to eleven. Malini needs her handout and her medicines.' },
        { id: 'hd1', say: 'The new visit sits at the top of her history. Dispensing shows as pending, because nothing has been handed over yet.',
            run: async f => {
                await f.spot(page.locator('.card.border-l-teal-600').first(), 'Today\'s visit');
                await f.hold(1.5);
                await f.spot(page.getByRole('region', { name: 'Dispensing status' }).first(), 'Pending dispensing');
            } },
        { id: 'hd2', say: 'Print Visit prepares her handout: the clinic letterhead, her details, the diagnosis, and a clear medicine table.',
            run: async f => {
                await f.unspot();
                await f.click(page.getByRole('link', { name: 'Print Visit' }).first());
                await button('Print visit').waitFor();
                await f.spot(page.locator('table'), 'Rx table');
            } },
        { id: 'hd3', say: 'Her instructions and review date are included, with a reminder to confirm an appointment. Your private notes are never printed.',
            run: async f => {
                await f.unspot();
                await f.scrollBy(420);
                await f.spot(page.getByText('Please confirm an appointment', { exact: false }).locator('xpath=..'), 'Review date');
            } },
        { id: 'hd4', say: 'Print visit sends it to the clinic printer, or saves it as a PDF.',
            speak: 'Print visit sends it to the clinic printer, or saves it as a P D F.',
            run: async f => {
                await f.unspot();
                await f.spot(button('Print visit'), 'Print or save as PDF');
                await f.hold(1.2);
                await f.unspot();
                await f.click(button('Back'));
                await page.getByRole('heading', { name: 'Visit History' }).waitFor();
            } },
        { id: 'hd5', say: 'Dispensing is a separate step, on purpose. Her prescription is shown read only. Here you record what the clinic actually handed over.',
            run: async f => {
                await f.click(link('Record dispensing').first());
                await page.getByRole('heading', { name: 'Dispensing', exact: true }).waitFor();
                await f.spot(page.getByRole('heading', { name: 'Clinical treatment (read only)' }).locator('xpath=..'), 'Treatment, read only');
            } },
        { id: 'hd6', say: 'Each line is matched to a stock item, with the actual quantity. Only thirty vitamin D capsules go home today.',
            run: async f => {
                await f.unspot();
                await f.spot(page.getByLabel('Inventory item').first(), 'Stock item');
                await f.hold(1.2);
                await f.unspot();
                await f.type(page.getByLabel('Actual quantity dispensed').nth(2), '30');
            } },
        { id: 'hd7', say: 'Confirm, and record. Stock is reduced exactly once, even if the connection hiccups and you press it twice.',
            run: async f => {
                await f.click(page.locator('form').getByRole('checkbox'));
                await f.click(button('Record dispensing'));
                await toast('Dispensing recorded');
                await f.spot(page.getByRole('region', { name: 'Dispensing status' }).first(), 'Dispensed · stock recorded');
            } },
        { id: 'hd8', say: 'Made a mistake? Open it again and save a correction. Only the difference is applied to stock.',
            run: async f => {
                await f.unspot();
                await f.click(link('Review or correct dispensing').first());
                await f.type(page.getByLabel('Actual quantity dispensed').nth(2), '28');
                await f.click(page.locator('form').getByRole('checkbox'));
                await f.click(button('Save dispensing correction'));
                await toast('Dispensing correction recorded');
            } },
        { id: 'hd9', say: 'Setting every quantity to zero turns the button into Reverse dispensing. That returns the quantities to stock, and keeps the history. We will leave this one as it is.',
            run: async f => {
                await f.click(link('Review or correct dispensing').first());
                for (let i = 0; i < 3; i += 1) await f.type(page.getByLabel('Actual quantity dispensed').nth(i), '0', { delay: 20 });
                await f.spot(button('Reverse dispensing'), 'Reversal returns stock');
                await f.hold(1.8);
                await f.unspot();
                await f.click(page.locator('form').getByRole('link', { name: 'Cancel' }));
            } },
        { id: 'hd10', say: 'When a patient buys their medicines elsewhere, record no clinic dispensing. The task closes honestly, and stock is not touched.',
            run: async f => {
                await f.click(nav('Overview'));
                await f.click(page.locator('.attention-card.tone-blue'));
                await page.getByRole('heading', { name: 'Dispensing', exact: true }).waitFor();
                const quantities = page.getByLabel('Actual quantity dispensed');
                for (let i = 0; i < await quantities.count(); i += 1) await f.type(quantities.nth(i), '0', { delay: 20 });
                await f.click(page.locator('form').getByRole('checkbox'));
                await f.spot(button('Record no clinic dispensing'), 'No clinic dispensing');
                await f.hold(1.2);
                await f.unspot();
                await f.click(button('Record no clinic dispensing'));
                await toast('Dispensing recorded');
            } },

        // 8 ------------------------------------------------------------------
        { card: 7, id: 'c8', say: 'Two in the afternoon. Time to catch up on reviews and records.' },
        { id: 'fu1', say: 'Follow-ups lists every pending review in date order. Kavindi\'s thyroid review is overdue, with the reason noted.',
            run: async f => {
                await f.click(nav('Follow-ups'));
                await f.spot(page.locator('.card').filter({ hasText: 'Kavindi Perera' }), 'Overdue review');
            } },
        { id: 'fu2', say: 'From each review you can start the visit, open the profile, or mark it done, for example after a phone review. Remember, a review reminder is not a booking.',
            run: async f => {
                const sunil = page.locator('.card').filter({ hasText: 'Sunil Bandara' });
                await f.spot(sunil.locator('.flex.flex-wrap.items-center'), 'Start · Profile · Done');
                await f.hold(1.5);
                await f.unspot();
                await f.click(sunil.getByRole('button', { name: 'Mark Done' }));
                await sunil.waitFor({ state: 'detached' });
            } },
        { id: 'fu3', say: 'Start Visit opens a consultation linked to the review, and the review closes automatically when you complete that visit.',
            run: async f => {
                await f.click(page.locator('.card').filter({ hasText: 'Kavindi Perera' }).getByRole('link', { name: 'Start Visit' }));
                await page.getByRole('heading', { name: 'Kavindi Perera' }).waitFor();
                await f.spot(page.locator('.consultation-context'), 'Last visit: tests requested');
                await f.hold(1.5);
                await f.unspot();
                await f.click(button('Back'));
            } },
        { id: 'vs1', say: 'Consultations keeps unfinished work at the top, like Thilini\'s from last night, separate from completed visits.',
            run: async f => {
                await f.click(nav('Consultations'));
                await f.spot(page.getByRole('region', { name: 'Unfinished consultations' }), 'Unfinished work');
            } },
        { id: 'vs2', say: 'Completed visits are grouped by date, with their fees. Search by patient, and open any visit to jump to the full record.',
            run: async f => {
                await f.unspot();
                await f.type(page.getByLabel('Search completed visits by patient'), 'Malini');
                await f.spot(page.getByRole('region', { name: 'Completed visits' }), 'Completed visits');
            } },
        { id: 'vs3', say: 'Need to amend a completed visit? Edit it from the history. It is reviewed and saved the same way, and if treatment changes after dispensing, dispensing is flagged for a re-check.',
            run: async f => {
                await f.unspot();
                await f.click(page.getByRole('region', { name: 'Completed visits' }).getByRole('button').first());
                await page.getByRole('heading', { name: 'Visit History' }).waitFor();
                await f.click(page.getByRole('link', { name: 'Edit Visit' }).first());
                await page.getByText('Edit consultation').waitFor();
                await f.spot(page.locator('.workflow-header').first(), 'Editing a completed visit');
                await f.hold(1.2);
                await f.unspot();
                await f.click(button('Back'));
            } },
        { id: 'vs4', say: 'New Visit, from Consultations, starts by asking who the consultation is for, with a button to register someone new.',
            run: async f => {
                await f.click(nav('Consultations'));
                await f.click(link('New Visit'));
                await f.spot(page.getByRole('region', { name: 'Choose a patient' }), 'Who is it for?');
                await f.hold(1);
                await f.unspot();
            } },
        { id: 'vs5', say: 'Reviews due also appear on Today, each with its own Start review button.',
            run: async f => {
                await f.click(nav('Today'));
                await f.spot(page.getByRole('region', { name: 'Reviews due' }), 'Reviews due today');
            } },

        // 9 ------------------------------------------------------------------
        { card: 8, id: 'c9', say: 'Half past four. A delivery has arrived.' },
        { id: 'md1', say: 'Medicines is your stock record: quantity, price, cost and supplier for every item.',
            run: async f => {
                await f.unspot(); await f.click(nav('Medicines'));
                await f.spot(page.locator('.card').first(), 'One medicine');
            } },
        { id: 'md2', say: 'Low stock is flagged against each item\'s own threshold, and anything expiring within thirty days is marked in red.',
            run: async f => {
                await f.spot(page.locator('.card').filter({ hasText: 'Salbutamol' }), 'Low stock');
                await f.hold(2);
                await f.spot(page.locator('.card').filter({ hasText: 'Oral rehydration' }), 'Expiring soon');
            } },
        { id: 'md3', say: 'When a delivery arrives, search for the item, edit it, update the stock, and save. You can also set each medicine\'s low-stock threshold here.',
            run: async f => {
                await f.unspot(); await f.scrollTop();
                await f.type(page.getByLabel('Search medicines'), 'amox');
                await f.click(page.getByRole('link', { name: 'Edit Amoxicillin 500 mg' }));
                await page.getByRole('heading', { name: 'Edit Item' }).waitFor();
                await f.type(page.locator('input[name="stock"]'), '118');
                await f.spot(page.locator('input[name="lowStockThreshold"]'), 'Low-stock threshold');
                await f.hold(1);
                await f.unspot();
                await f.click(button('Save Item'));
                await page.getByRole('heading', { name: 'Medicines' }).waitFor();
            } },
        { id: 'md4', say: 'Adding a medicine takes a few seconds. Items can also be deleted, after a confirmation. Stock only ever changes through dispensing or your own edits.',
            run: async f => {
                await f.click(link('Add medicine'));
                await f.type(page.locator('input[name="name"]'), 'Zinc sulphate 20 mg');
                await f.type(page.locator('input[name="stock"]'), '100');
                await f.type(page.locator('input[name="unit"]'), 'tablets');
                await f.type(page.locator('input[name="cost"]'), '3');
                await f.type(page.locator('input[name="sellingPrice"]'), '6');
                await f.type(page.locator('input[name="supplier"]'), 'Coastal Medical Supplies');
                await f.click(button('Save Item'));
                await page.getByRole('heading', { name: 'Medicines' }).waitFor();
                await f.spot(page.getByRole('button', { name: 'Delete Zinc sulphate 20 mg' }), 'Delete, with confirmation');
            } },

        // 10 -----------------------------------------------------------------
        { card: 9, id: 'c10', say: 'Six o\'clock. Out of the consulting room, but never out of reach.' },
        { id: 'ph1', say: 'On your phone, Hope Clinic becomes a compact app. Today, Patients and Follow-ups sit at the bottom, within reach of your thumb.',
            run: async f => {
                await f.unspot(); await f.hide();
                await f.goto('/__film/phone');
                await phone.getByRole('heading', { name: 'Today', exact: true }).waitFor();
            } },
        { id: 'ph2', say: 'The menu opens every other section, with sign out at the bottom. Looking up a patient between sessions is quick, and easy to read on a small screen.',
            run: async f => {
                await f.click(phone.getByRole('button', { name: 'Open navigation' }));
                await f.hold(1);
                await f.click(phone.getByRole('navigation', { name: 'Clinic navigation' }).getByRole('link', { name: 'Patients' }));
                await f.type(phone.getByLabel('Search patients'), 'Malini');
                await f.click(phone.getByRole('link', { name: 'Open record' }));
                await phone.getByRole('heading', { name: 'Malini Jayasuriya' }).waitFor();
            } },
        { id: 'of1', say: 'If the connection drops, a banner tells you at once. Keep unfinished work open, and check each save once you are back online. And when an app update is ready, it asks you to save your work in every clinic tab first.',
            run: async f => {
                await f.goto('/today');
                await page.locator('article.agenda-row').first().waitFor();
                await f.hold(1.5);
                await f.layer(() => window.__film.lift(48));
                await context.setOffline(true);
                await page.getByText('You are offline', { exact: false }).waitFor();
                await f.spot(page.getByText('You are offline', { exact: false }).locator('xpath=../..'), 'Offline notice');
                await f.hold(4.5);
                await f.unspot();
                await context.setOffline(false);
                await f.layer(() => window.__film.lift(0));
            } },

        // 11 -----------------------------------------------------------------
        { card: 10, id: 'c11', say: 'Seven in the evening. The last patient has gone home.' },
        { id: 'end1', say: 'A last look at Overview: today\'s completed visits and recorded charges, and anything still needing attention. Thilini\'s unfinished consultation is still waiting, so it will greet you tomorrow too.',
            run: async f => {
                await f.click(nav('Overview'));
                await page.getByRole('heading', { name: /Good day/ }).waitFor();
                await f.spot(page.locator('.attention-grid'), 'Still needs attention');
                await f.hold(2.5);
                await f.spot(page.locator('.today-record'), 'Completed today');
            } },
        { id: 'end2', say: 'Finally, sign out. That closes access on this computer until the next clinic day.',
            run: async f => {
                await f.unspot();
                await f.click(button('Sign Out'));
                await page.getByRole('heading', { name: 'Hope Clinic', exact: true }).waitFor();
            } },
        { closing: true, id: 'close', say: 'That is a full day at Hope Clinic. Open your hours, find or register the patient, consult, save unfinished when you are interrupted, review and finish, record dispensing, and sign out. Everything else is there the moment you need it.' },
    ];
}

export { PHONE_STAGE };

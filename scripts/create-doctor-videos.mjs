import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const ROOT = resolve('.');
const OUTPUT_DIR = resolve('.local-test/doctor-videos');
const TEMP_DIR = join(OUTPUT_DIR, 'working');
const BASE_URL = 'http://127.0.0.1:15181';
const DOCTOR_EMAIL = 'doctor@example.test';
const DOCTOR_PASSWORD = 'Synthetic-test-password-123';
const PATIENT_NAME = 'Amina Perera — synthetic demo';
const PATIENT_PHONE = '0005550142';
const VOICE = process.env.WALKTHROUGH_VOICE || 'Microsoft Zira Desktop';
const FAST_CHECK = process.env.WALKTHROUGH_FAST === 'true';
const POWERSHELL = `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;

function clinicDate(value = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(value);
}

function addDays(date, days) {
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString().slice(0, 10);
}

function run(command, args, options = {}) {
    return new Promise((resolvePromise, reject) => {
        const child = spawn(command, args, { cwd: ROOT, stdio: options.quiet ? 'pipe' : 'inherit', ...options });
        let stdout = '', stderr = '';
        if (options.quiet) {
            child.stdout.on('data', chunk => { stdout += chunk; });
            child.stderr.on('data', chunk => { stderr += chunk; });
        }
        child.on('error', reject);
        child.on('exit', code => code === 0 ? resolvePromise({ stdout, stderr })
            : reject(new Error(`${basename(command)} exited with ${code}${stderr ? `\n${stderr}` : ''}`)));
    });
}

async function exists(path) {
    try { await access(path, fsConstants.X_OK); return true; } catch { return false; }
}

async function findFfmpeg() {
    if (process.env.FFMPEG_PATH && await exists(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    const local = process.env.LOCALAPPDATA;
    if (local) {
        const appRoot = join(local, 'CapCut', 'Apps');
        try {
            const versions = (await readdir(appRoot, { withFileTypes: true }))
                .filter(entry => entry.isDirectory()).map(entry => entry.name).sort().reverse();
            for (const version of versions) {
                const candidate = join(appRoot, version, 'ffmpeg.exe');
                if (await exists(candidate)) return candidate;
            }
        } catch { /* Fall through to PATH. */ }
    }
    try { await run('ffmpeg', ['-version'], { quiet: true }); return 'ffmpeg'; }
    catch { throw new Error('ffmpeg was not found. Set FFMPEG_PATH to an ffmpeg executable.'); }
}

function firestoreValue(value) {
    if (value === null) return { nullValue: null };
    if (value instanceof Date) return { timestampValue: value.toISOString() };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
    if (typeof value === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, firestoreValue(item)])) } };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    return { stringValue: String(value) };
}

async function seed(path, data) {
    const response = await fetch(`http://127.0.0.1:8080/v1/projects/demo-hope-clinic/databases/(default)/documents/${path}`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, firestoreValue(value)])) }),
    });
    if (!response.ok) throw new Error(`Could not seed ${path}: ${response.status}`);
}

async function seedWalkthroughData(scheduleDate) {
    await run(process.execPath, ['tests/seed-demo.mjs']);
    await Promise.all([
        seed('inventory/walkthrough-low-stock', {
            name: 'Synthetic Low-stock Inhaler', stock: 4, unit: 'units', cost: 800,
            sellingPrice: 950, supplier: 'Synthetic Supplier', lowStockThreshold: 5,
            expiryDate: addDays(scheduleDate, 21),
        }),
        seed('followups/walkthrough-followup', {
            patientId: 'demo-booking-patient', visitId: 'demo-structured', date: addDays(scheduleDate, -1),
            time: '15:30', notes: 'Synthetic review task', status: 'pending',
        }),
        seed('visits/walkthrough-today-visit', {
            patientId: 'demo-patient', date: scheduleDate, time: '09:15',
            complaint: 'Synthetic routine review', diagnosis: 'Synthetic stable review',
            prescriptions: [], investigations: [], patientInstructions: 'Continue the synthetic care plan.',
            consultationFee: 2500, medicineFee: 0, cost: 2500,
        }),
        seed('visitDrafts/walkthrough-draft', {
            visitId: 'walkthrough-draft-visit', patientId: 'demo-patient', appointmentId: '',
            mode: 'new', revision: 0, updatedByName: 'Demo Doctor', updatedAt: new Date(),
            form: {
                patientId: 'demo-patient', date: scheduleDate, time: '09:40', complaint: 'Synthetic unfinished review',
                diagnosis: '', notes: '', patientInstructions: '', prescriptions: [], investigations: [],
                nextVisitDate: '', nextVisitTime: '', consultationFee: '', medicineFee: '', cost: 0,
            },
        }),
    ]);
    console.log('[video] Rich synthetic walkthrough fixtures are ready.');
}

function wavDuration(buffer) {
    if (buffer.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Expected a RIFF WAV file.');
    let offset = 12, byteRate = 0, dataSize = 0;
    while (offset + 8 <= buffer.length) {
        const id = buffer.toString('ascii', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        if (id === 'fmt ') byteRate = buffer.readUInt32LE(offset + 16);
        if (id === 'data') { dataSize = size; break; }
        offset += 8 + size + (size % 2);
    }
    if (!byteRate || !dataSize) throw new Error('Could not read WAV duration.');
    return dataSize / byteRate;
}

function psLiteral(value) {
    return `'${String(value).replaceAll("'", "''")}'`;
}

async function makeSpeech(videoId, scenes) {
    const audioDir = join(TEMP_DIR, videoId, 'speech');
    await mkdir(audioDir, { recursive: true });
    for (let index = 0; index < scenes.length; index += 1) {
        const scene = scenes[index];
        const stem = String(index + 1).padStart(2, '0');
        const textPath = join(audioDir, `${stem}.txt`);
        const wavPath = join(audioDir, `${stem}.wav`);
        await writeFile(textPath, scene.narration, 'utf8');
        const script = [
            "$ErrorActionPreference = 'Stop'",
            'Add-Type -AssemblyName System.Speech',
            '$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer',
            `$speaker.SelectVoice(${psLiteral(VOICE)})`,
            '$speaker.Rate = -1',
            '$speaker.Volume = 100',
            `$speaker.SetOutputToWaveFile(${psLiteral(wavPath)})`,
            `$speaker.Speak((Get-Content -LiteralPath ${psLiteral(textPath)} -Raw))`,
            '$speaker.Dispose()',
        ].join('; ');
        await run(POWERSHELL, ['-NoProfile', '-Command', script], { quiet: true });
        scene.wavPath = wavPath;
        scene.speechSeconds = wavDuration(await readFile(wavPath));
        scene.targetSeconds = FAST_CHECK ? 1.25 : Math.max(scene.minimumSeconds || 5.5, scene.speechSeconds + 1.35);
    }
}

async function addPresenter(page, data, retries = 2) {
    try {
        await page.evaluate(payload => {
        document.getElementById('doctor-video-overlay')?.remove();
        document.getElementById('doctor-video-style')?.remove();
        const style = document.createElement('style');
        style.id = 'doctor-video-style';
        style.textContent = `
            #doctor-video-overlay{position:fixed;z-index:2147483646;pointer-events:none;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;}
            #doctor-video-overlay .demo-badge{display:inline-flex;align-items:center;gap:7px;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#94f1dc;}
            #doctor-video-overlay.caption{left:300px;right:28px;bottom:24px;padding:17px 20px 18px;border-radius:18px;background:linear-gradient(135deg,rgba(8,28,39,.97),rgba(17,50,61,.96));color:white;border:1px solid rgba(255,255,255,.18);border-top:3px solid #2dd4bf;box-shadow:0 24px 65px rgba(7,23,32,.36);}
            #doctor-video-overlay.caption h2{margin:5px 0 4px;color:white;font-size:24px;line-height:1.15;font-weight:760;letter-spacing:-.02em;}
            #doctor-video-overlay.caption p{margin:0;color:#d8e9ed;font-size:14px;line-height:1.45;max-width:940px;}
            #doctor-video-overlay.caption .progress{position:absolute;right:18px;top:15px;color:#9fb7c0;font-size:12px;font-weight:700;}
            #doctor-video-overlay.title{inset:0;display:flex;align-items:center;justify-content:center;text-align:center;background:radial-gradient(circle at 24% 20%,rgba(45,212,191,.27),transparent 32%),linear-gradient(145deg,#071b26 0%,#123947 52%,#0b252f 100%);color:white;}
            #doctor-video-overlay.title .title-inner{max-width:780px;padding:52px;}
            #doctor-video-overlay.title img{width:92px;height:92px;border-radius:25px;margin:0 auto 24px;box-shadow:0 18px 50px rgba(0,0,0,.32);}
            #doctor-video-overlay.title h1{margin:12px 0;color:white;font-size:54px;line-height:1.04;letter-spacing:-.04em;font-weight:780;}
            #doctor-video-overlay.title p{margin:12px auto 0;color:#d8e9ed;font-size:21px;line-height:1.5;max-width:700px;}
            #doctor-video-overlay.title .synthetic{margin-top:30px;display:inline-block;padding:8px 13px;border:1px solid rgba(255,255,255,.2);border-radius:999px;color:#b9cfd6;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;}
            .doctor-video-highlight{outline:4px solid rgba(20,184,166,.96)!important;outline-offset:5px!important;box-shadow:0 0 0 10px rgba(20,184,166,.18)!important;border-radius:12px!important;transition:all .25s ease!important;}
            @media(max-width:640px){#doctor-video-overlay.caption{left:12px;right:12px;bottom:70px;padding:13px 14px 14px;border-radius:14px}#doctor-video-overlay.caption h2{font-size:18px;padding-right:35px}#doctor-video-overlay.caption p{font-size:12px;line-height:1.35}#doctor-video-overlay.title h1{font-size:36px}#doctor-video-overlay.title p{font-size:16px}#doctor-video-overlay.title .title-inner{padding:28px}}
        `;
        document.head.append(style);
        const overlay = document.createElement('section');
        overlay.id = 'doctor-video-overlay';
        overlay.className = payload.kind === 'title' ? 'title' : 'caption';
        if (payload.kind === 'title') {
            const inner = document.createElement('div'); inner.className = 'title-inner';
            const image = document.createElement('img'); image.src = '/logo.png'; image.alt = '';
            const badge = document.createElement('div'); badge.className = 'demo-badge'; badge.textContent = payload.badge;
            const heading = document.createElement('h1'); heading.textContent = payload.title;
            const copy = document.createElement('p'); copy.textContent = payload.body;
            const synthetic = document.createElement('div'); synthetic.className = 'synthetic'; synthetic.textContent = 'Synthetic demonstration · No production patient data';
            inner.append(image, badge, heading, copy, synthetic); overlay.append(inner);
        } else {
            const badge = document.createElement('div'); badge.className = 'demo-badge'; badge.textContent = payload.badge;
            const heading = document.createElement('h2'); heading.textContent = payload.title;
            const copy = document.createElement('p'); copy.textContent = payload.body;
            const progress = document.createElement('span'); progress.className = 'progress'; progress.textContent = `${payload.index}/${payload.total}`;
            overlay.append(badge, heading, copy, progress);
        }
            document.body.append(overlay);
        }, data);
    } catch (error) {
        if (retries > 0 && /Execution context was destroyed|navigation/i.test(error.message)) {
            await page.waitForLoadState('domcontentloaded').catch(() => {});
            await page.waitForTimeout(150);
            return addPresenter(page, data, retries - 1);
        }
        throw error;
    }
}

async function removePresenter(page) {
    await page.evaluate(() => {
        document.getElementById('doctor-video-overlay')?.remove();
        document.querySelectorAll('.doctor-video-highlight').forEach(element => element.classList.remove('doctor-video-highlight'));
    }).catch(() => {});
}

async function highlight(locator) {
    if (!locator) return;
    try {
        await locator.first().scrollIntoViewIfNeeded();
        await locator.first().evaluate(element => {
            document.querySelectorAll('.doctor-video-highlight').forEach(item => item.classList.remove('doctor-video-highlight'));
            element.classList.add('doctor-video-highlight');
        });
    } catch { /* A missing optional highlight should not interrupt recording. */ }
}

async function showScene(page, scene, index, total, action) {
    const started = Date.now();
    console.log(`[video] ${String(index + 1).padStart(2, '0')}/${total} ${scene.title}`);
    await removePresenter(page);
    await addPresenter(page, {
        kind: scene.kind || 'caption', badge: scene.badge || 'Doctor walkthrough',
        title: scene.title, body: scene.body, index: index + 1, total,
    });
    await page.waitForTimeout(scene.kind === 'title' ? 500 : 350);
    if (action) {
        await action();
        await page.waitForTimeout(250);
        const overlayExists = await page.locator('#doctor-video-overlay').count();
        if (!overlayExists) await addPresenter(page, {
            kind: scene.kind || 'caption', badge: scene.badge || 'Doctor walkthrough',
            title: scene.title, body: scene.body, index: index + 1, total,
        });
    }
    if (scene.highlight) await highlight(scene.highlight());
    const remaining = scene.targetSeconds * 1000 - (Date.now() - started);
    if (remaining > 0) await page.waitForTimeout(remaining);
    scene.actualSeconds = (Date.now() - started) / 1000;
}

async function makeAudio(ffmpeg, videoId, scenes, initialSeconds, finalSeconds) {
    const audioDir = join(TEMP_DIR, videoId, 'timeline');
    await mkdir(audioDir, { recursive: true });
    const segmentPaths = [];
    async function silence(name, seconds) {
        const target = join(audioDir, `${name}.wav`);
        await run(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', seconds.toFixed(3), '-c:a', 'pcm_s16le', target]);
        segmentPaths.push(target);
    }
    await silence('00-initial', Math.max(initialSeconds, 0.1));
    for (let index = 0; index < scenes.length; index += 1) {
        const scene = scenes[index];
        const target = join(audioDir, `${String(index + 1).padStart(2, '0')}-scene.wav`);
        await run(ffmpeg, [
            '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-i', scene.wavPath,
            '-filter_complex', '[1:a]adelay=350,volume=1.0[n];[0:a][n]amix=inputs=2:duration=first:dropout_transition=0',
            '-t', scene.actualSeconds.toFixed(3), '-ar', '44100', '-c:a', 'pcm_s16le', target,
        ]);
        segmentPaths.push(target);
    }
    await silence('99-final', finalSeconds);
    const concatPath = join(audioDir, 'concat.txt');
    await writeFile(concatPath, segmentPaths.map(path => `file '${path.replaceAll("'", "'\\''")}'`).join('\n'), 'utf8');
    const output = join(TEMP_DIR, videoId, 'narration.wav');
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatPath, '-c:a', 'pcm_s16le', output]);
    return output;
}

async function finishVideo(ffmpeg, videoId, rawPath, audioPath, outputName) {
    const output = join(OUTPUT_DIR, outputName);
    const rawCopy = join(TEMP_DIR, videoId, 'recording.webm');
    await copyFile(rawPath, rawCopy);
    await run(ffmpeg, [
        '-y', '-loglevel', 'error', '-i', rawCopy, '-i', audioPath,
        '-c:v', 'mpeg4', '-q:v', '5', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', output,
    ]);
    await run(ffmpeg, ['-v', 'error', '-i', output, '-f', 'null', 'NUL']);
    return output;
}

async function newRecording(browser, videoId, size = { width: 1280, height: 720 }) {
    const rawDir = join(TEMP_DIR, videoId, 'raw');
    await mkdir(rawDir, { recursive: true });
    const context = await browser.newContext({
        viewport: size, recordVideo: { dir: rawDir, size }, timezoneId: 'Asia/Colombo',
        serviceWorkers: 'block', colorScheme: 'light', reducedMotion: 'reduce',
    });
    await context.route('**/*', route => {
        const url = new URL(route.request().url());
        return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return { context, page, video: page.video(), started: Date.now() };
}

async function recordDoctorWalkthrough(browser, ffmpeg, scheduleDate) {
    const videoId = 'doctor-walkthrough';
    const state = { patientUrl: '' };

    const scenes = [
        {
            kind: 'title', title: 'Hope Clinic: the complete doctor walkthrough',
            body: 'A practical tour of a clinic day, from the first booking to the final stock check.',
            narration: 'Welcome to Hope Clinic. This walkthrough follows a complete clinic day, then explores every workspace the doctor can use. All names and records shown here are synthetic demonstrations.',
            minimumSeconds: 9,
        },
        {
            title: 'Secure sign-in and a protected workspace',
            body: 'The approved clinic account stays signed in until explicit sign-out. Protected pages return to this screen after sign-out.',
            narration: 'Start by signing in with the approved clinic account. The browser remembers the account for day-to-day convenience, but patient and clinical pages remain protected and sign-out closes access.',
        },
        {
            title: 'Overview turns the day into a short priority list',
            body: 'Today’s flow, unfinished consultations, dispensing, due reviews, low stock, and completed care are visible together.',
            narration: 'The Overview is a decision screen, not a wall of charts. It summarizes today’s flow and brings unfinished consultations, dispensing tasks, due reviews, and low stock into one needs-attention list.',
        },
        {
            title: 'Today is the operational home',
            body: 'Change the date, use variable clinic hours, and reserve 30, 45, or 60-minute appointments. Existing bookings survive a session closure.',
            narration: 'Today is the operational home. Choose the clinic date, open one or more sessions for variable working hours, and book thirty, forty-five, or sixty minute appointments. Closing a session stops new bookings without deleting existing ones.',
        },
        {
            title: 'Find the right patient before starting care',
            body: 'Search by name, contact number, or record ID. Patient identity stays visible throughout booking and treatment.',
            narration: 'Use Patients for fast lookup by name, phone number, or record I D. Open a result to review identity, allergies, open appointments, and the clinical history before continuing care.',
        },
        {
            title: 'Register identity and safety information',
            body: 'Record demographics, allergies, address, past history, ongoing medicines, and family history. Possible duplicates must be reviewed.',
            narration: 'For a new patient, begin with identity and allergies. Address, past conditions, ongoing medicines, and family history are available when needed. Matching names or phone numbers trigger a deliberate duplicate review before saving.',
        },
        {
            title: 'Book, reschedule, or classify attendance',
            body: 'Only available times are offered. The same appointment card supports reschedule, cancel, did-not-attend, arrival, and consultation start.',
            narration: 'Choose an available slot and confirm it. The appointment card then supports rescheduling, cancellation, did-not-attend, marking arrival, or starting care. Walk-ins use the same capacity rules instead of bypassing the schedule.',
        },
        {
            title: 'Safety context follows the patient into consultation',
            body: 'Identity, recorded allergies, and earlier visits stay close to the new clinical entry.',
            narration: 'When consultation starts, the patient identity and recorded allergies remain prominent. Previous visits can be expanded for context, while today’s entry stays focused on the current complaint and assessment.',
        },
        {
            title: 'Clinical notes and patient instructions stay distinct',
            body: 'Complaint and diagnosis form the record. Private notes are never printed; patient instructions are designed for the handout.',
            narration: 'Record the complaint and diagnosis, then add private clinical notes when needed. Optional English dictation can assist note entry. Patient instructions are separate because they are intended to appear on the printed handout.',
        },
        {
            title: 'Treatment stays explicit and clinically reviewable',
            body: 'Prescriptions capture medicine, planned quantity, dose, frequency, duration, and directions. Investigations remain structured.',
            narration: 'Each prescription keeps the medicine, planned clinic quantity, dose, frequency, duration, and directions explicit. Inventory suggestions help select the right stock item, and a new medicine can be added without hiding the clinical meaning. Investigations are recorded separately.',
        },
        {
            title: 'Return plans create review work—not phantom bookings',
            body: 'A follow-up date creates a due task. Appointment time is reserved only through the schedule. Fees are recorded as clinical values.',
            narration: 'Add a return date and optional requested time when review is needed. This creates a follow-up task, not a reserved appointment. Consultation and medicine fees can also be recorded, clearly separated from any cash reconciliation.',
        },
        {
            title: 'Save unfinished is durable clinic storage',
            body: 'It preserves patient and appointment identity, survives tab recovery loss, and neither completes the appointment nor changes stock.',
            narration: 'Use Save unfinished whenever work must continue later or on another signed-in clinic browser. The protected draft preserves the patient and appointment identity. It does not create a completed visit, close the appointment, or dispense stock.',
        },
        {
            title: 'Resume returns to the exact clinical work',
            body: 'Today and Consultations both surface saved work. A conflict warning prevents one stale copy from silently overwriting another.',
            narration: 'Resume from the appointment or from Consultations, then explicitly load the saved draft. Browser-tab recovery is only a convenience. The clinic draft is the durable copy, and revision checks stop conflicting edits from silently overwriting each other.',
        },
        {
            title: 'Completion requires a final clinical review',
            body: 'The review dialog confirms identity, diagnosis, treatment, directions, investigations, instructions, return plan, and fees.',
            narration: 'Review and finish opens a final clinical summary. Confirm the patient, diagnosis, treatment directions, investigations, patient advice, return plan, and fees. The doctor acknowledgement is required before the completed record is created.',
        },
        {
            title: 'The patient record connects the whole care story',
            body: 'Edit the profile, book a return, inspect appointments, expand medical history, and open, edit, print, or dispense from visit history.',
            narration: 'The patient record connects safety information, current appointments, background history, and visits. From here the doctor can edit the profile, book a return, start new care, edit a visit, print it, or continue to dispensing.',
        },
        {
            title: 'Print is a patient-facing handout',
            body: 'Treatment directions, investigations, and patient instructions print cleanly. Private clinical notes are deliberately excluded.',
            narration: 'The print view is designed for a patient-facing handout. It includes treatment directions, investigations, and patient instructions, while deliberately excluding private clinical notes. Use the print button for the clinic printer or save to P D F.',
        },
        {
            title: 'Clinical saving and dispensing are separate',
            body: 'The completed treatment is read-only here. Select the actual inventory item and quantity only after checking the patient and directions.',
            narration: 'A completed clinical visit is never blocked just because inventory is inaccurate. Dispensing is a separate doctor-reviewed action. The saved treatment remains read-only while the actual stock item and quantity supplied are recorded.',
        },
        {
            title: 'Corrections are auditable and stock-safe',
            body: 'Retrying the same operation cannot change stock twice. Corrections apply only the difference; reversal returns the recorded quantity.',
            narration: 'If the actual quantity changes, reopen dispensing and save a correction. Only the difference changes stock. Setting recorded quantities to zero exposes an explicit reversal, returning stock while preserving the audit history. Stock checks are never silently bypassed.',
        },
        {
            title: 'Consultations separates drafts from completed records',
            body: 'Resume unfinished work at the top, then search and open completed care by patient and date.',
            narration: 'Consultations keeps unfinished work visibly separate from completed visits. Resume a protected draft at the top, or search completed care by patient and open the full patient record for detail.',
        },
        {
            title: 'Follow-ups are an actionable review list',
            body: 'See overdue tasks, start the review, open the patient profile, or mark the task done. Booking remains a separate choice.',
            narration: 'Follow-ups collects pending review tasks and highlights overdue work. Start the next visit, inspect the patient profile, or mark the task done. If the patient needs a reserved time, book it separately in Today.',
        },
        {
            title: 'Medicines shows the stock picture honestly',
            body: 'Search stock, spot low or expiring items, and add, edit, or delete medicine records with quantity, unit, price, cost, supplier, and threshold.',
            narration: 'Medicines is the stock workspace. Search by medicine name, identify low or soon-expiring items, and maintain quantity, unit, price, cost, supplier, expiry, and the low-stock threshold. Add, edit, and deliberate delete controls are available.',
        },
        {
            title: 'Laptop-first, phone-ready, and explicit about connectivity',
            body: 'The responsive navigation keeps Today, Patients, and Follow-ups close. Offline and update notices protect unsaved clinical work.',
            narration: 'The main workflow is designed for the doctor’s laptop, with a compact phone layout for lookup and quick review. The installable app shows connection and update notices, and reminds the doctor to save unfinished work before applying an update.',
        },
        {
            kind: 'title', title: 'A simple first-session rhythm',
            body: 'Sign in → open Today → find or register → book or add walk-in → consult → Save unfinished or review and finish → record dispensing → sign out.',
            narration: 'For the first real session, remember one rhythm. Sign in, open Today, find or register the patient, book or add a walk-in, consult, save unfinished or review and finish, record any clinic dispensing, and sign out when the day is complete.',
            minimumSeconds: 11,
        },
    ];

    await makeSpeech(videoId, scenes);
    const recording = await newRecording(browser, videoId);
    const { context, page, video, started } = recording;
    await page.clock.install({ time: new Date(`${scheduleDate}T04:30:00Z`) });
    const actions = [
        async () => { await page.goto(`${BASE_URL}/today`); await page.getByRole('heading', { name: 'Hope Clinic', exact: true }).waitFor(); },
        async () => {
            await page.getByLabel('Email Address', { exact: true }).fill(DOCTOR_EMAIL);
            await page.getByLabel('Password', { exact: true }).fill(DOCTOR_PASSWORD);
            await page.getByRole('button', { name: 'Log In', exact: true }).click();
            await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
        },
        async () => { await page.goto(`${BASE_URL}/`); await page.getByRole('heading', { name: /Good day/ }).waitFor(); scenes[2].highlight = () => page.getByRole('heading', { name: 'Needs attention' }); },
        async () => {
            await page.goto(`${BASE_URL}/today`); await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
            const hours = page.locator('summary').filter({ hasText: 'Clinic hours' }); await hours.click(); scenes[3].highlight = () => page.getByRole('region', { name: 'Appointment agenda' });
        },
        async () => {
            await page.goto(`${BASE_URL}/patients`); await page.getByRole('heading', { name: 'Patients', exact: true }).waitFor();
            await page.getByPlaceholder('Name, contact or record ID').fill('0000000000'); scenes[4].highlight = () => page.getByRole('region', { name: 'Patient results' });
        },
        async () => {
            await page.goto(`${BASE_URL}/patients/new?next=booking&date=${scheduleDate}`); await page.getByRole('heading', { name: 'Register a patient' }).waitFor();
            await page.getByLabel('Full name', { exact: true }).fill(PATIENT_NAME);
            await page.getByLabel('Age', { exact: true }).fill('37');
            await page.locator('#patient-gender').selectOption('Female');
            await page.getByLabel('Contact number', { exact: true }).fill(PATIENT_PHONE);
            await page.getByRole('button', { name: 'Add Item', exact: true }).first().click();
            await page.getByPlaceholder('Allergen').fill('Synthetic penicillin allergy');
            await page.getByPlaceholder('Reaction and relevant details').fill('Synthetic rash — demonstration only');
            scenes[5].highlight = () => page.getByText('Allergies', { exact: true }).first();
        },
        async () => {
            await page.getByRole('button', { name: 'Save & book appointment', exact: true }).click();
            const booking = page.getByRole('region', { name: 'Book an appointment', exact: true }); await booking.waitFor();
            await booking.getByRole('radio', { name: '11:00–11:30', exact: true }).check();
            await booking.getByRole('button', { name: 'Confirm appointment', exact: true }).click(); await booking.waitFor({ state: 'detached' });
            let row = page.locator('article.agenda-row').filter({ hasText: PATIENT_NAME }); await row.getByRole('button', { name: 'Reschedule' }).click();
            const reschedule = page.getByRole('region', { name: 'Reschedule appointment', exact: true }); await reschedule.waitFor();
            await reschedule.getByRole('radio', { name: '11:30–12:00', exact: true }).check();
            await reschedule.getByRole('button', { name: 'Confirm new time', exact: true }).click(); await reschedule.waitFor({ state: 'detached' });
            row = page.locator('article.agenda-row').filter({ hasText: PATIENT_NAME }); await row.locator('summary').filter({ hasText: 'Other actions' }).click(); scenes[6].highlight = () => row;
        },
        async () => {
            let row = page.locator('article.agenda-row').filter({ hasText: PATIENT_NAME });
            await row.getByRole('button', { name: 'Mark arrived', exact: true }).click();
            row = page.locator('article.agenda-row').filter({ hasText: PATIENT_NAME }); await row.getByRole('button', { name: 'Start consultation', exact: true }).click();
            await page.getByRole('heading', { name: PATIENT_NAME, exact: true }).waitFor(); scenes[7].highlight = () => page.getByRole('region', { name: 'Recorded allergies' });
        },
        async () => {
            await page.locator('#complaint').fill('Synthetic cough improving over three days');
            await page.locator('#diagnosis').fill('Synthetic upper respiratory assessment');
            await page.locator('summary').filter({ hasText: 'Private clinical notes' }).click();
            await page.locator('#notes').fill('PRIVATE SYNTHETIC NOTE — excluded from print');
            await page.locator('#patientInstructions').fill('Rest, maintain fluids, and return if synthetic warning signs occur.');
            scenes[8].highlight = () => page.locator('#notes');
        },
        async () => {
            await page.getByRole('button', { name: 'Add Prescription', exact: true }).click();
            await page.getByLabel('Medication', { exact: true }).fill('Synthetic Medicine');
            await page.getByRole('button', { name: /Synthetic Medicine.*pcs/ }).first().click();
            await page.getByLabel('Medicine quantity', { exact: true }).fill('3');
            await page.getByLabel('Dosage', { exact: true }).fill('500 mg');
            await page.getByLabel('Frequency', { exact: true }).fill('Twice daily');
            await page.getByLabel('Duration', { exact: true }).fill('5 days');
            await page.getByLabel('Notes / Instructions', { exact: true }).fill('Take after food');
            await page.locator('summary').filter({ hasText: 'Investigations / labs' }).click();
            await page.getByRole('button', { name: 'Add Investigation', exact: true }).click();
            await page.getByPlaceholder('e.g. CBC, X-Ray Chest').fill('Synthetic complete blood count');
            scenes[9].highlight = () => page.getByLabel('Medication', { exact: true });
        },
        async () => {
            await page.locator('summary').filter({ hasText: 'Follow-up date and time' }).click();
            await page.locator('#nextVisitDate').fill(addDays(scheduleDate, 14)); await page.locator('#nextVisitTime').fill('15:30');
            await page.locator('summary').filter({ hasText: 'Fees' }).click();
            await page.locator('#consultationFee').fill('2500'); await page.locator('#medicineFee').fill('150');
            scenes[10].highlight = () => page.locator('#nextVisitDate');
        },
        async () => {
            await page.getByRole('button', { name: 'Save unfinished', exact: true }).click();
            await page.getByText('Unfinished consultation saved. Resume it from Visits or Today.', { exact: true }).waitFor();
            await page.evaluate(() => sessionStorage.clear());
            scenes[11].highlight = () => page.getByText('Unfinished consultation saved. Resume it from Visits or Today.', { exact: true });
        },
        async () => {
            await page.getByRole('link', { name: 'Return to Today', exact: true }).click();
            let row = page.locator('article.agenda-row').filter({ hasText: PATIENT_NAME }); await row.getByRole('button', { name: 'Resume consultation', exact: true }).click();
            await page.getByRole('button', { name: 'Resume saved draft', exact: true }).waitFor(); await page.getByRole('button', { name: 'Resume saved draft', exact: true }).click();
            await page.locator('#diagnosis').waitFor(); scenes[12].highlight = () => page.getByRole('button', { name: 'Review & finish', exact: true });
        },
        async () => {
            await page.getByRole('button', { name: 'Review & finish', exact: true }).click();
            await page.getByRole('dialog', { name: 'Review consultation' }).waitFor(); scenes[13].highlight = () => page.getByRole('dialog', { name: 'Review consultation' });
        },
        async () => {
            const review = page.getByRole('dialog', { name: 'Review consultation' }); await review.getByRole('checkbox').check();
            await review.getByRole('button', { name: 'Complete clinical visit', exact: true }).click();
            await page.getByRole('heading', { name: PATIENT_NAME, exact: true }).waitFor(); state.patientUrl = page.url();
            scenes[14].highlight = () => page.getByText('Visit History', { exact: true });
        },
        async () => {
            await page.getByRole('link', { name: 'Print Visit', exact: true }).first().click();
            await page.getByRole('button', { name: 'Print visit', exact: true }).waitFor(); scenes[15].highlight = () => page.getByText('Rest, maintain fluids, and return if synthetic warning signs occur.', { exact: true });
        },
        async () => {
            await page.getByRole('button', { name: 'Back', exact: true }).click();
            await page.getByRole('heading', { name: PATIENT_NAME, exact: true }).waitFor();
            await page.getByRole('link', { name: 'Record dispensing', exact: true }).click(); await page.getByRole('heading', { name: 'Dispensing', exact: true }).waitFor();
            await page.getByLabel('Actual quantity dispensed', { exact: true }).fill('3');
            scenes[16].highlight = () => page.getByRole('heading', { name: 'Actual clinic dispensing' });
        },
        async () => {
            await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Record dispensing', exact: true }).click();
            await page.getByRole('link', { name: 'Review or correct dispensing', exact: true }).click(); await page.getByLabel('Actual quantity dispensed', { exact: true }).fill('2');
            await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Save dispensing correction', exact: true }).click();
            await page.getByRole('link', { name: 'Review or correct dispensing', exact: true }).click(); await page.getByLabel('Actual quantity dispensed', { exact: true }).fill('0');
            scenes[17].highlight = () => page.getByRole('button', { name: 'Reverse dispensing', exact: true });
        },
        async () => {
            await page.goto(`${BASE_URL}/visits`); await page.getByRole('heading', { name: 'Consultations', exact: true }).waitFor();
            await page.getByLabel('Search completed visits by patient').fill('Amina'); scenes[18].highlight = () => page.getByRole('region', { name: 'Unfinished consultations' });
        },
        async () => { await page.goto(`${BASE_URL}/followups`); await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor(); scenes[19].highlight = () => page.getByText('Overdue', { exact: true }).first(); },
        async () => {
            await page.goto(`${BASE_URL}/inventory`); await page.getByRole('heading', { name: 'Medicines', exact: true }).waitFor();
            await page.getByLabel('Search medicines').fill('Synthetic'); scenes[20].highlight = () => page.getByText('Low Stock', { exact: true }).first();
        },
        async () => {
            await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${BASE_URL}/patients/demo-patient`); await page.getByRole('heading', { name: 'Synthetic Patient', exact: true }).waitFor();
            await page.getByRole('button', { name: 'Open navigation', exact: true }).click(); scenes[21].highlight = () => page.getByRole('navigation', { name: 'Primary navigation' });
        },
        async () => {
            await page.getByRole('button', { name: 'Sign Out', exact: true }).click(); await page.getByRole('heading', { name: 'Hope Clinic', exact: true }).waitFor();
            await page.setViewportSize({ width: 1280, height: 720 });
        },
    ];

    for (let index = 0; index < scenes.length; index += 1) await showScene(page, scenes[index], index, scenes.length, actions[index]);
    const initialSeconds = Math.max(0.1, (Date.now() - started - scenes.reduce((sum, scene) => sum + scene.actualSeconds * 1000, 0)) / 1000);
    await page.waitForTimeout(1200); await removePresenter(page);
    await context.close();
    const rawPath = await video.path();
    const audio = await makeAudio(ffmpeg, videoId, scenes, initialSeconds, 1.2);
    return finishVideo(ffmpeg, videoId, rawPath, audio, '01-hope-clinic-doctor-walkthrough.mp4');
}

async function recordProductPitch(browser, ffmpeg, scheduleDate) {
    const videoId = 'product-pitch';
    const scenes = [
        {
            kind: 'title', badge: 'Hope Clinic', title: 'Care first. Admin second.',
            body: 'A focused clinical workspace for an independent doctor.',
            narration: 'Hope Clinic is a focused clinical workspace built around the reality of an independent doctor: variable hours, quick phone lookup, and care that should never be buried under administration.', minimumSeconds: 9,
        },
        {
            badge: 'One clear start', title: 'Know what needs attention now',
            body: 'Today’s patients, unfinished care, due reviews, dispensing, and stock risk—without dashboard clutter.',
            narration: 'One calm overview shows the clinic flow and the work still needing attention. The doctor can move from today’s patients to unfinished care, reviews, dispensing, or stock in a single step.',
        },
        {
            badge: 'Flexible scheduling', title: 'The clinic adapts to the doctor’s hours',
            body: 'Open the real working sessions. Offer 30, 45, or 60-minute appointments. Fit walk-ins into actual capacity.',
            narration: 'Scheduling follows the doctor, not a fixed template. Open the hours actually being worked, offer the right appointment length, and fit walk-ins into real available capacity.',
        },
        {
            badge: 'Safer consultations', title: 'Identity and allergies stay in view',
            body: 'Patient context, earlier visits, explicit prescriptions, investigations, private notes, and printable advice live in one clinical flow.',
            narration: 'During consultation, identity, allergies, and earlier care stay visible. Treatment directions remain explicit, private notes stay private, and patient advice is ready for a clean handout.',
        },
        {
            badge: 'Work without fear', title: 'Save unfinished. Resume anywhere approved.',
            body: 'Durable drafts preserve patient and appointment identity without creating a visit or touching stock.',
            narration: 'If the consultation pauses, Save unfinished creates a protected resumable draft. It does not complete the visit, close the appointment, or change a single stock item.',
        },
        {
            badge: 'Clinical integrity', title: 'Treatment is saved before stock is touched',
            body: 'Dispensing is a separate reviewed action with visible status, retry safety, corrections, and reversals.',
            narration: 'Clinical decisions never disappear because inventory is inaccurate. Dispensing is recorded separately, with visible status, retry-safe stock changes, deliberate corrections, and auditable reversals.',
        },
        {
            badge: 'Continuity of care', title: 'Patients, reviews, visits, and medicines stay connected',
            body: 'Find the next action without turning the clinic into a complex hospital system.',
            narration: 'Patient history, return plans, completed consultations, and medicine stock stay connected. It is enough structure for continuity of care, without the weight of a hospital system.',
        },
        {
            badge: 'Laptop first · phone ready', title: 'A calm workspace wherever the doctor looks',
            body: 'Responsive navigation, protected routes, explicit sign-out, and installable app behavior support real clinic use.',
            narration: 'Hope Clinic is designed for the doctor’s laptop and ready for phone lookup. Protected routes, explicit sign-out, connection notices, and installable app behavior support dependable daily use.',
        },
        {
            kind: 'title', badge: 'Hope Clinic', title: 'More attention for the patient',
            body: 'A simpler clinic day. A safer clinical record. A workflow the doctor can trust.',
            narration: 'Hope Clinic gives the doctor a simpler day, a safer record, and more attention for the patient. Calm, practical, and built for the way an independent clinic actually works.', minimumSeconds: 10,
        },
    ];
    await makeSpeech(videoId, scenes);
    const recording = await newRecording(browser, videoId);
    const { context, page, video, started } = recording;
    await page.clock.install({ time: new Date(`${scheduleDate}T04:30:00Z`) });
    const actions = [
        async () => { await page.goto(`${BASE_URL}/today`); await page.getByRole('heading', { name: 'Hope Clinic', exact: true }).waitFor(); },
        async () => {
            await page.getByLabel('Email Address', { exact: true }).fill(DOCTOR_EMAIL); await page.getByLabel('Password', { exact: true }).fill(DOCTOR_PASSWORD);
            await page.getByRole('button', { name: 'Log In', exact: true }).click(); await page.goto(`${BASE_URL}/`); await page.getByRole('heading', { name: /Good day/ }).waitFor();
            scenes[1].highlight = () => page.getByRole('heading', { name: 'Needs attention' });
        },
        async () => { await page.goto(`${BASE_URL}/today`); await page.getByRole('heading', { name: 'Today', exact: true }).waitFor(); scenes[2].highlight = () => page.getByRole('region', { name: 'Appointment agenda' }); },
        async () => { await page.goto(`${BASE_URL}/patients/demo-patient`); await page.getByRole('heading', { name: 'Synthetic Patient', exact: true }).waitFor(); scenes[3].highlight = () => page.getByRole('region', { name: 'Recorded allergies' }); },
        async () => { await page.goto(`${BASE_URL}/visits`); await page.getByRole('heading', { name: 'Consultations', exact: true }).waitFor(); scenes[4].highlight = () => page.getByRole('region', { name: 'Unfinished consultations' }); },
        async () => { await page.goto(`${BASE_URL}/visits/demo-structured/dispensing`); await page.getByRole('heading', { name: 'Dispensing', exact: true }).waitFor(); scenes[5].highlight = () => page.getByRole('heading', { name: 'Actual clinic dispensing' }); },
        async () => { await page.goto(`${BASE_URL}/followups`); await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor(); scenes[6].highlight = () => page.getByRole('link', { name: 'Start Visit', exact: true }).first(); },
        async () => { await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${BASE_URL}/patients/demo-patient`); await page.getByRole('heading', { name: 'Synthetic Patient', exact: true }).waitFor(); await page.getByRole('button', { name: 'Open navigation', exact: true }).click(); scenes[7].highlight = () => page.getByRole('navigation', { name: 'Primary navigation' }); },
        async () => { await page.setViewportSize({ width: 1280, height: 720 }); },
    ];
    for (let index = 0; index < scenes.length; index += 1) await showScene(page, scenes[index], index, scenes.length, actions[index]);
    const initialSeconds = Math.max(0.1, (Date.now() - started - scenes.reduce((sum, scene) => sum + scene.actualSeconds * 1000, 0)) / 1000);
    await page.waitForTimeout(1200); await removePresenter(page); await context.close();
    const rawPath = await video.path();
    const audio = await makeAudio(ffmpeg, videoId, scenes, initialSeconds, 1.2);
    return finishVideo(ffmpeg, videoId, rawPath, audio, '02-hope-clinic-product-pitch.mp4');
}

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
    throw new Error('Video generation requires the local Auth and Firestore emulators. Production connections are forbidden.');
}

const scheduleDate = clinicDate(new Date(Date.now() + 86400000));
const ffmpeg = await findFfmpeg();
await rm(OUTPUT_DIR, { recursive: true, force: true });
await mkdir(TEMP_DIR, { recursive: true });
await seedWalkthroughData(scheduleDate);

process.env.VITE_USE_EMULATORS = 'true';
const server = await createServer({ server: { host: '127.0.0.1', port: 15181, strictPort: true, watch: { ignored: ['**/.local-test/**'] } } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
    const walkthrough = await recordDoctorWalkthrough(browser, ffmpeg, scheduleDate);
    const pitch = await recordProductPitch(browser, ffmpeg, scheduleDate);
    const manifest = {
        generatedAt: new Date().toISOString(), syntheticOnly: true, voice: VOICE,
        videos: [
            { title: 'Hope Clinic doctor walkthrough', path: walkthrough },
            { title: 'Hope Clinic product pitch', path: pitch },
        ],
    };
    await writeFile(join(OUTPUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    console.log(`\n[video] Created:\n${walkthrough}\n${pitch}`);
} finally {
    await browser.close();
    await server.close();
}

// Produces both Hope Clinic films from a fictional clinic running on the
// local emulators. Run with `npm run films` (FILM_FAST=1 for a quick
// selector rehearsal without narration). Output: .local-test/films/
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { buildWorld, FILM_DOCTOR } from './world.mjs';
import { Director, Recorder, overlayScript } from './director.mjs';
import { screenplay, openingCard, chapterCard, closingCard, CHAPTERS, PHONE_STAGE } from './walkthrough.mjs';
import { PITCH_LINES, captureStills, pitchTimeline, renderPitch } from './pitch.mjs';
import { RATE, loadWav, mixFilm, scoreCalm, scorePulse, sfx, writeStereoWav } from './audio.mjs';

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
    throw new Error('The films must run on the local emulators (npm run films). Production is never used.');
}

const FAST = process.env.FILM_FAST === '1';
const ONLY = process.env.FILM_ONLY || 'both'; // 'walkthrough' skips the advert
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const OUT = resolve('.local-test/films');
const WORK = join(OUT, 'working');
const TTS_PY = resolve('.local-test/tts/venv/Scripts/python.exe');
const VOICE = resolve('.local-test/tts/voices/en_US-lessac-medium.onnx');
const PORT = 15190, BASE = `http://127.0.0.1:${PORT}`;
const HIDE_DEMO_BANNER = '#root > .bg-amber-100{display:none!important}';

function run(command, args) {
    return new Promise((resolvePromise, reject) => {
        const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'] });
        child.on('error', reject);
        child.on('exit', code => code === 0 ? resolvePromise() : reject(new Error(`${command} exited with ${code}`)));
    });
}

const splitSentences = text => text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g).map(s => s.trim()).filter(Boolean);

async function narrate(jobs) {
    const dir = join(WORK, 'voice');
    await mkdir(dir, { recursive: true });
    if (FAST) return Object.fromEntries(jobs.map(job => [job.id, { duration: 0.4, sentences: splitSentences(job.caption).map((_, i) => ({ start: i * 0.1, end: i * 0.1 + 0.1 })), captions: [], path: null }]));
    await writeFile(join(dir, 'jobs.json'), JSON.stringify(jobs.map(({ id, text, speed }) => ({ id, text, speed }))), 'utf8');
    await run(TTS_PY, [resolve('scripts/films/tts.py'), join(dir, 'jobs.json'), dir, VOICE]);
    const timing = JSON.parse(await readFile(join(dir, 'timing.json'), 'utf8'));
    return Object.fromEntries(jobs.map(job => {
        const clip = timing[job.id], captions = splitSentences(job.caption);
        // Captions follow the voice sentence by sentence; fall back to length-weighted timing.
        const starts = captions.length === clip.sentences.length ? clip.sentences.map(s => s.start)
            : captions.reduce((acc, text, i) => (acc.push(i ? acc[i - 1] + captions[i - 1].length / job.caption.length * clip.duration : 0), acc), []);
        return [job.id, { ...clip, path: join(dir, `${job.id}.wav`), captions: captions.map((text, i) => ({ text, start: starts[i] })) }];
    }));
}

const fmt = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

async function finish({ video, voiceEvents, narration, effects, music, musicGain, duckTo, seconds, output, loudness, chapters = [], title }) {
    const voice = [];
    for (const event of voiceEvents) if (narration[event.id].path) voice.push({ at: event.at, samples: await loadWav(narration[event.id].path) });
    const sounds = { click: sfx.click(), whoosh: sfx.whoosh(), chime: sfx.chime() };
    const mix = mixFilm(seconds, {
        voice, music, musicGain, duckTo,
        effects: effects.map(e => ({ ...e, samples: e.name === 'key' ? sfx.key(e.seed) : sounds[e.name] })),
    });
    const wav = join(WORK, basename(output, '.mp4') + '.wav');
    await writeStereoWav(wav, mix.l, mix.r);
    const meta = join(WORK, basename(output, '.mp4') + '.ffmeta');
    const lines = [';FFMETADATA1', `title=${title}`, 'artist=Hope Clinic', 'comment=Demonstration with fictional patients only'];
    chapters.forEach((chapter, i) => {
        const end = chapters[i + 1]?.at ?? seconds;
        lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(chapter.at * 1000)}`, `END=${Math.round(end * 1000)}`, `title=${chapter.title}`);
    });
    await writeFile(meta, lines.join('\n') + '\n', 'utf8');
    await run(FFMPEG, ['-y', '-loglevel', 'error', '-i', video, '-i', wav, '-i', meta, '-map', '0:v', '-map', '1:a', '-map_metadata', '2', '-map_chapters', '2',
        '-c:v', 'copy', '-af', `loudnorm=I=${loudness}:TP=-1.5:LRA=11`, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', output]);
}

async function filmWalkthrough(browser, today) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, timezoneId: 'Asia/Colombo', locale: 'en-GB', serviceWorkers: 'block' });
    await context.addInitScript(overlayScript);
    await context.addInitScript(css => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); }), HIDE_DEMO_BANNER);
    await context.route('**/__film/phone', route => route.fulfill({ contentType: 'text/html', body: PHONE_STAGE }));
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('dialog', dialog => dialog.accept());
    await page.clock.install({ time: new Date(`${today}T03:42:00Z`) }); // 09:12 in Colombo

    const steps = screenplay({ page, context, today });
    const narration = await narrate([
        ...steps.map(step => ({ id: step.id, text: step.speak || step.say, caption: step.say, speed: 1.02 })),
        ...PITCH_LINES.map(line => ({ id: line.id, text: line.say, caption: line.say, speed: 1.1 })),
    ]);
    await page.goto(`${BASE}/login`);
    await page.getByRole('heading', { name: 'Hope Clinic', exact: true }).waitFor();
    const raw = join(WORK, 'walkthrough-picture.mkv');
    const recorder = new Recorder(page, raw, { ffmpeg: FFMPEG });
    const f = new Director(page, recorder, narration);
    Object.assign(f, { base: BASE, credentials: FILM_DOCTOR });
    await recorder.start();
    await f.hold(0.4);

    for (const [index, step] of steps.entries()) {
        const label = step.card != null ? CHAPTERS[step.card] : null;
        try {
            if (step.opening || step.closing || label) {
                const card = step.opening ? openingCard() : step.closing ? closingCard() : chapterCard(step.card);
                f.chapter(step.opening ? 'Welcome' : step.closing ? 'Your daily rhythm' : `${label.time} · ${label.title}`);
                await f.unspot(); await f.clearCaption(); await f.hide();
                await f.layer(([html, sky, from]) => { window.__film.card(html, sky); const sun = document.getElementById('film-sun'); if (sun) sun.style.offsetDistance = from + '%'; }, [card.html, card.sky, card.from]);
                f.sound('whoosh', 0.1);
                await f.hold(0.5);
                await f.layer(to => { const sun = document.getElementById('film-sun'); if (sun) sun.style.offsetDistance = to + '%'; }, card.to);
                const kicker = f.kicker; f.kicker = '';
                await f.say(step.id, { lead: 0.7 });
                await f.clearCaption();
                await f.hold(step.closing ? 2.5 : 0.8);
                if (!step.closing) await f.layer(() => window.__film.uncard());
                f.kicker = label ? `${label.time} · ${label.title}` : kicker;
                await f.hold(0.5);
                continue;
            }
            if (recorder.failure) throw recorder.failure;
            const voice = f.say(step.id);
            await step.run?.(f);
            await voice;
            await f.hold(0.35);
        } catch (error) {
            await page.screenshot({ path: join(WORK, `failed-${index}-${step.id}.png`) }).catch(() => {});
            throw new Error(`Walkthrough step ${step.id} failed: ${error.message}`);
        }
    }
    await f.hold(0.5);
    const seconds = await recorder.stop();
    await context.close();
    const output = join(OUT, '01-a-day-at-hope-clinic.mp4');
    await finish({ video: raw, voiceEvents: f.voice, narration, effects: f.effects, music: scoreCalm(seconds + 2), musicGain: 0.2, duckTo: 0.38,
        seconds, output, loudness: -16, chapters: f.chapters, title: 'A day at Hope Clinic: the complete guide' });
    await writeFile(join(OUT, '01-chapters.txt'), 'A day at Hope Clinic: chapters\n\n' + f.chapters.map(c => `${fmt(c.at)}  ${c.title}`).join('\n') + '\n', 'utf8');
    console.log(`[film] Walkthrough ready (${fmt(seconds)})`);
    return { narration, seconds };
}

async function filmPitch(browser, narration) {
    const stills = join(WORK, 'stills');
    const boxes = await captureStills(browser, BASE, stills, FILM_DOCTOR);
    const timeline = pitchTimeline(narration);
    const picture = join(WORK, 'pitch-picture.mp4');
    await renderPitch(browser, { timeline, boxes, stillsDir: stills, logo: resolve('public/logo.png'), output: picture, ffmpeg: FFMPEG, fps: FAST ? 10 : 30 });
    const voiceEvents = timeline.scenes.filter(s => s.voiceId).map(s => ({ id: s.voiceId, at: s.start + 0.3 }));
    const effects = [{ name: 'whoosh', at: timeline.dropAt - 0.45, gain: 0.12 }, { name: 'chime', at: timeline.outroAt + 0.2, gain: 0.1 }];
    const output = join(OUT, '02-hope-clinic-advert.mp4');
    await finish({ video: picture, voiceEvents, narration, effects, music: scorePulse(timeline.total + 2, { dropAt: timeline.dropAt, outroAt: timeline.outroAt }),
        musicGain: 0.62, duckTo: 0.55, seconds: timeline.total, output, loudness: -14, title: 'Hope Clinic: care first, admin second' });
    console.log(`[film] Advert ready (${fmt(timeline.total)})`);
}

await rm(WORK, { recursive: true, force: true });
await mkdir(WORK, { recursive: true });
const { today } = await buildWorld();
process.env.VITE_USE_EMULATORS = 'true';
const server = await createServer({ logLevel: 'warn', server: { host: '127.0.0.1', port: PORT, strictPort: true, watch: { ignored: ['**/.local-test/**'] } } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--lang=en-GB'] }); // the installed Google Chrome
try {
    const { narration } = await filmWalkthrough(browser, today);
    if (ONLY !== 'walkthrough') await filmPitch(browser, narration);
} finally {
    await browser.close();
    await server.close();
}

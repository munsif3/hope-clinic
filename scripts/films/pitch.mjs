// Film 2 — the product advertisement. Fresh stills of the live app are
// composited on a motion-design stage and rendered frame by frame, so every
// cut lands exactly on the beat of the generated score.
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const PITCH_LINES = [
    { id: 'p-hook', scene: 'hook', say: 'Every clinic day begins with a promise.' },
    { id: 'p-promise', scene: 'promise', say: 'To see every patient clearly. And to miss nothing.' },
    { id: 'p-reveal', scene: 'reveal', say: 'Meet Hope Clinic. The calm clinical workspace, built for the independent doctor.' },
    { id: 'p-overview', scene: 'overview', say: 'Your whole day, in one clear view.' },
    { id: 'p-today', scene: 'today', say: 'Clinic hours that follow your life, not a template.' },
    { id: 'p-consult', scene: 'consult', say: 'Allergies and history stay in sight, while you care.' },
    { id: 'p-draft', scene: 'draft', say: 'Interrupted? Save unfinished, and pick up exactly where you left off.' },
    { id: 'p-dispense', scene: 'dispense', say: 'Treatment is saved first. Stock is recorded separately, and safely.' },
    { id: 'p-print', scene: 'print', say: 'A clean handout your patient can actually read.' },
    { id: 'p-phone', scene: 'phone', say: 'And it is with you, on your phone, too.' },
    { id: 'p-end', scene: 'end', say: 'Hope Clinic. More time for the patient in front of you.' },
];

const HIDE_DEMO_BANNER = '#root > .bg-amber-100{display:none!important}';

// ------------------------------------------------------------ stills

export async function captureStills(browser, base, dir, credentials) {
    await mkdir(dir, { recursive: true });
    const boxes = {};
    async function session(viewport, scale) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: scale, timezoneId: 'Asia/Colombo', serviceWorkers: 'block' });
        await context.addInitScript(css => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); }), HIDE_DEMO_BANNER);
        const page = await context.newPage();
        page.on('dialog', dialog => dialog.accept());
        await page.goto(base + '/login');
        await page.getByLabel('Email Address').fill(credentials.email);
        await page.getByLabel('Password').fill(credentials.password);
        await page.getByRole('button', { name: 'Log In' }).click();
        await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
        return { context, page };
    }
    async function shot(page, name, path, ready, targets = {}, prepare) {
        await page.goto(base + path);
        await ready(page).waitFor();
        if (prepare) await prepare(page);
        await page.waitForTimeout(700);
        boxes[name] = {};
        for (const [key, locator] of Object.entries(targets)) boxes[name][key] = await locator(page).first().boundingBox();
        const file = join(dir, `${name}.jpg`);
        // The handout is captured on its own, without the app shell or its screen-only buttons.
        if (name === 'print') {
            await page.addStyleTag({ content: '.print\\:hidden{display:none!important}' });
            await page.locator('div.bg-white.min-h-screen').first().screenshot({ path: file, type: 'jpeg', quality: 92 });
        } else await page.screenshot({ path: file, type: 'jpeg', quality: 92, fullPage: !name.startsWith('phone') });
    }

    const desk = await session({ width: 1280, height: 800 }, 2);
    const p = desk.page;
    await shot(p, 'overview', '/', page => page.getByRole('heading', { name: /Good day/ }), { attention: page => page.locator('.attention-grid') });
    await shot(p, 'today', '/today', page => page.getByRole('region', { name: 'Appointment agenda' }), { agenda: page => page.locator('article.agenda-row') });
    await shot(p, 'consult', '/visits/new?patientId=p-farah', page => page.locator('#diagnosis'), {
        allergy: page => page.getByRole('region', { name: 'Recorded allergies' }), context: page => page.locator('.consultation-context'),
    }, async page => {
        await page.locator('#complaint').fill('Sneezing settled; now a dry cough at night');
        await page.locator('#diagnosis').fill('Allergic rhinitis with post-nasal drip');
    });
    await shot(p, 'visits', '/visits', page => page.getByRole('region', { name: 'Unfinished consultations' }), { unfinished: page => page.getByRole('region', { name: 'Unfinished consultations' }) });
    await shot(p, 'dispense', '/visits/v-a-malini/dispensing', page => page.getByRole('heading', { name: 'Actual clinic dispensing' }), { actual: page => page.getByRole('heading', { name: 'Clinical treatment (read only)' }).locator('xpath=..') });
    await shot(p, 'followups', '/followups', page => page.getByRole('heading', { name: 'Follow-ups' }), { overdue: page => page.locator('.card') });
    await shot(p, 'print', '/visits/v-a-malini/print', page => page.getByRole('button', { name: 'Print visit' }));
    await desk.context.close();

    const mobile = await session({ width: 390, height: 844 }, 3);
    await shot(mobile.page, 'phone-today', '/today', page => page.getByRole('region', { name: 'Appointment agenda' }));
    await shot(mobile.page, 'phone-patient', '/patients/p-malini', page => page.getByRole('heading', { name: 'Malini Jayasuriya' }));
    await mobile.context.close();
    console.log('[pitch] Stills captured');
    return boxes;
}

// ------------------------------------------------------------ timeline

// Scene lengths come from the narration, rounded to whole beats of the score
// so that every cut falls on the music. The reveal starts on a bar line: the
// drop.
export function pitchTimeline(narration, bpm = 100) {
    const beat = 60 / bpm, bar = beat * 4, scenes = [];
    let t = 0.6;
    const order = ['hook', 'promise', 'reveal', 'overview', 'today', 'consult', 'draft', 'dispense', 'print', 'phone', 'montage', 'end'];
    for (const name of order) {
        const line = PITCH_LINES.find(item => item.scene === name);
        const voice = line ? narration[line.id].duration : 0;
        let length = name === 'montage' ? bar * 2 : Math.ceil((voice + (name === 'reveal' ? 1.6 : 0.9)) / (beat * 2)) * beat * 2;
        if (name === 'end') length = Math.max(length, bar * 3);
        if (name === 'promise') length = Math.ceil((t + length) / bar) * bar - t; // land the reveal on a bar line
        scenes.push({ name, start: t, end: t + length, voiceId: line?.id, sentences: line ? narration[line.id].sentences : [] });
        t += length;
    }
    return { scenes, total: t + 1.4, beat, bar, dropAt: scenes[2].start, outroAt: scenes.at(-1).start };
}

// ------------------------------------------------------------ stage

function stageHtml(timeline, boxes) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
html,body{width:1280px;height:720px;overflow:hidden;background:#07191c}
body{font-family:"Segoe UI Variable Display","Segoe UI",sans-serif;color:#12302e}
.layer{position:absolute;inset:0}
#bg-dark{background:radial-gradient(1200px 700px at 30% 20%,#123c40 0%,#07191c 70%)}
#bg-paper{background:linear-gradient(180deg,#f7f1e6 0%,#ebe6da 100%)}
#grain{opacity:.25;background-image:radial-gradient(rgba(60,40,10,.08) 1px,transparent 1px);background-size:3px 3px}
.scene{position:absolute;inset:0;visibility:hidden}
.w{display:inline-block;white-space:pre}
.big{position:absolute;left:0;right:0;text-align:center;font-family:Georgia,serif;color:#f4efe6;font-size:64px;letter-spacing:-.02em;line-height:1.1}
.head{position:absolute;left:76px;top:210px;width:430px;font-family:Georgia,serif;font-size:50px;line-height:1.08;letter-spacing:-.02em;color:#12302e}
.kick{position:absolute;left:78px;top:176px;font-size:12px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#0f766e}
.laptop{position:absolute;left:520px;top:120px;width:720px;transform-origin:50% 60%}
.laptop .lid{position:relative;width:720px;height:464px;padding:14px;border-radius:22px 22px 8px 8px;background:#10292c;box-shadow:0 50px 90px rgba(16,41,44,.35)}
.laptop .screen{width:100%;height:100%;border-radius:8px;background-size:100% auto;background-repeat:no-repeat;background-color:#fff}
.laptop .base{width:800px;height:16px;margin-left:-40px;border-radius:0 0 18px 18px;background:linear-gradient(#cfd8d6,#98a6a3)}
.lift{position:absolute;border-radius:14px;background-repeat:no-repeat;box-shadow:0 30px 60px rgba(16,41,44,.35),0 0 0 3px #14b8a6;opacity:0}
.chip{position:absolute;padding:10px 18px;border-radius:999px;background:#0f766e;color:#fff;font-size:20px;font-weight:600;opacity:0}
.paper{position:absolute;left:600px;top:40px;width:520px;height:760px;background-size:100% auto;background-repeat:no-repeat;background-color:#fff;box-shadow:0 40px 80px rgba(16,41,44,.3);transform-origin:50% 30%}
.phone{position:absolute;width:250px;height:540px;padding:10px;border-radius:40px;background:#0d1f22;box-shadow:0 40px 80px rgba(13,31,34,.35)}
.phone div{width:100%;height:100%;border-radius:31px;background-size:100% auto;background-repeat:no-repeat;background-color:#fff}
.sun{position:absolute;left:640px;width:230px;height:230px;margin-left:-115px;border-radius:50%;background:radial-gradient(circle at 40% 36%,#ffe7a8,#f7ae3e 72%);box-shadow:0 0 140px 40px rgba(247,174,62,.35)}
.logo{position:absolute;left:640px;width:120px;height:120px;margin-left:-60px;border-radius:30px;background:#fff url(/film-assets/logo.png) center/78% no-repeat;box-shadow:0 20px 50px rgba(16,41,44,.25)}
.word{position:absolute;left:0;right:0;text-align:center;font-family:Georgia,serif}
.tile{position:absolute;width:300px;height:188px;border-radius:12px;background-size:cover;opacity:.16;filter:grayscale(.4)}
.mark{position:absolute;right:16px;bottom:12px;font-size:10.5px;letter-spacing:.04em;color:rgba(120,140,138,.9)}
.flash{position:absolute;left:0;right:0;top:300px;text-align:center;font-family:Georgia,serif;font-size:72px;color:#f4efe6;letter-spacing:-.02em}
.step{position:absolute;left:78px;padding:14px 18px;border-radius:14px;background:#fff;box-shadow:0 12px 30px rgba(16,41,44,.12);font-size:18px;font-weight:600;color:#12302e;opacity:0}
.step b{color:#0f766e;margin-right:8px}
</style></head><body>
<div class="layer" id="bg-dark"></div><div class="layer" id="bg-paper"></div><div class="layer" id="grain"></div>
<section class="scene" id="hook"><div class="big" id="h1" style="top:270px"></div><div class="big" id="h2" style="top:350px;color:#8be3d3"></div></section>
<section class="scene" id="promise">
  ${['overview', 'today', 'consult', 'visits', 'dispense', 'followups'].map((n, i) => `<div class="tile" data-i="${i}" style="background-image:url(/film-assets/${n}.jpg)"></div>`).join('')}
  <div class="big" id="pr1" style="top:260px"></div><div class="big" id="pr2" style="top:350px;color:#8be3d3"></div></section>
<section class="scene" id="reveal"><div class="sun" id="rv-sun"></div><div class="logo" id="rv-logo" style="top:170px"></div>
  <div class="word" id="rv-name" style="top:318px;font-size:78px;letter-spacing:-.03em;color:#12302e"></div>
  <div class="word" id="rv-tag" style="top:420px;font-family:'Segoe UI';font-size:22px;color:#3b5754"></div></section>
${['overview', 'today', 'consult', 'draft', 'dispense'].map(name => `<section class="scene" id="${name}"><div class="kick"></div><div class="head"></div>
  <div class="laptop"><div class="lid"><div class="screen"></div></div><div class="base"></div></div><div class="lift"></div></section>`).join('')}
<section class="scene" id="print"><div class="kick"></div><div class="head"></div><div class="paper" style="background-image:url(/film-assets/print.jpg)"></div></section>
<section class="scene" id="phone"><div class="kick"></div><div class="head"></div>
  <div class="phone" id="ph-a" style="left:640px"><div style="background-image:url(/film-assets/phone-today.jpg)"></div></div>
  <div class="phone" id="ph-b" style="left:930px"><div style="background-image:url(/film-assets/phone-patient.jpg)"></div></div></section>
<section class="scene" id="montage"><div class="flash" id="flash"></div></section>
<section class="scene" id="end"><div class="sun" id="en-sun"></div><div class="logo" id="en-logo" style="top:150px"></div>
  <div class="word" id="en-name" style="top:292px;font-size:70px;letter-spacing:-.03em;color:#12302e"></div>
  <div class="word" id="en-line" style="top:390px;font-size:30px;color:#12302e"></div>
  <div class="word" id="en-small" style="top:470px;font-family:'Segoe UI';font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#0f766e"></div></section>
<div class="mark">Demonstration · fictional patients</div>
<script>
const T = ${JSON.stringify(timeline)}, BOX = ${JSON.stringify(boxes)};
const $ = s => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const outCubic = x => 1 - (1 - x) ** 3, inOut = x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2, outBack = x => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
const scene = Object.fromEntries(T.scenes.map(s => [s.name, s]));
function words(el, text) { el.innerHTML = text.split(' ').map(w => '<span class="w">' + w + ' </span>').join(''); }
function reveal(el, t, at, stagger = .09, dur = .55) {
  [...el.children].forEach((w, i) => { const q = outCubic(prog(t, at + i * stagger, at + i * stagger + dur)); w.style.opacity = q; w.style.transform = 'translateY(' + (1 - q) * 26 + 'px)'; });
}
function sentence(s, i) { return s.start + .3 + (s.sentences[i]?.start || 0); }
const COPY = {
  overview: ['Overview', 'Your whole day, in one clear view.', 'overview', 'attention'],
  today: ['Flexible scheduling', 'Hours that follow your life.', 'today', 'agenda'],
  consult: ['Safer consultations', 'Allergies stay in sight.', 'consult', 'allergy'],
  draft: ['Durable drafts', 'Interrupted? Pick up where you left off.', 'visits', 'unfinished'],
  dispense: ['Clinical integrity', 'Care saved first. Stock recorded safely.', 'dispense', 'actual'],
};
words($('#h1'), 'Every clinic day'); words($('#h2'), 'begins with a promise.');
words($('#pr1'), 'To see every patient clearly.'); words($('#pr2'), 'To miss nothing.');
words($('#rv-name'), 'Hope Clinic'); words($('#rv-tag'), 'The calm clinical workspace for the independent doctor.');
words($('#en-name'), 'Hope Clinic'); words($('#en-line'), 'More time for the patient in front of you.'); words($('#en-small'), 'Clinical workspace · laptop & phone');
for (const [name, [kick, head, still]] of Object.entries(COPY)) {
  const root = $('#' + name); root.querySelector('.kick').textContent = kick; words(root.querySelector('.head'), head);
  root.querySelector('.screen').style.backgroundImage = 'url(/film-assets/' + still + '.jpg)';
}
$('#print .kick').textContent = 'Printable handouts'; words($('#print .head'), 'A handout your patient can read.');
$('#phone .kick').textContent = 'Laptop first · phone ready'; words($('#phone .head'), 'With you, on your phone too.');
const MONTAGE = ['Allergy-first records', 'Flexible sessions', 'Walk-ins', 'Duplicate checks', 'Durable drafts', 'Reviewed completion', 'Printable handouts', 'Safe dispensing', 'Stock alerts', 'Follow-ups', 'Offline notice', 'Installable app', 'Protected sign-in', 'Hope Clinic'];
const chips = ['30 min', '45 min', '60 min'].map((label, i) => { const c = document.createElement('div'); c.className = 'chip'; c.textContent = label; $('#today').append(c); return c; });
const steps = ['<b>1</b>Treatment saved', '<b>2</b>Stock recorded'].map((html, i) => { const c = document.createElement('div'); c.className = 'step'; c.innerHTML = html; $('#dispense').append(c); return c; });

function laptopScene(name, t) {
  const s = scene[name], root = $('#' + name), local = t - s.start, len = s.end - s.start;
  reveal(root.querySelector('.head'), t, s.start + .15, .07);
  const k = root.querySelector('.kick'); k.style.opacity = outCubic(prog(t, s.start, s.start + .4));
  const q = outCubic(prog(t, s.start, s.start + .7)), drift = local / len;
  root.querySelector('.laptop').style.transform = 'perspective(1600px) translateX(' + (1 - q) * 260 + 'px) rotateY(' + (-16 + drift * 6) + 'deg) rotateX(4deg) scale(' + (.96 + drift * .04) + ')';
  root.querySelector('.screen').style.backgroundPosition = '0 ' + (-drift * 30) + 'px';
  const [, , still, key] = COPY[name], box = BOX[still] && BOX[still][key], lift = root.querySelector('.lift');
  if (box) {
    const w = Math.min(box.width, 560), h = Math.min(box.height, 250), scale = Math.min(1.25, 560 / w), lq = outBack(prog(t, s.start + 1.1, s.start + 1.6));
    Object.assign(lift.style, { width: w * scale + 'px', height: h * scale + 'px', left: (760 - w * scale / 2) + 'px', top: (430 - h * scale / 2 + (1 - lq) * 40) + 'px',
      backgroundImage: 'url(/film-assets/' + still + '.jpg)', backgroundSize: 1280 * scale + 'px auto', backgroundPosition: -box.x * scale + 'px ' + -box.y * scale + 'px',
      opacity: clamp(lq * 1.2), transform: 'scale(' + (.9 + .1 * lq) + ')' });
  }
}

window.render = t => {
  const dark = t < scene.reveal.start || (t >= scene.montage.start && t < scene.end.start);
  $('#bg-dark').style.opacity = dark ? 1 : 0; $('#bg-paper').style.opacity = dark ? 0 : 1;
  for (const s of T.scenes) $('#' + s.name).style.visibility = t >= s.start && t < s.end ? 'visible' : 'hidden';
  const hook = scene.hook, fadeIn = prog(t, 0, .8);
  document.body.style.opacity = fadeIn;
  reveal($('#h1'), t, hook.start + .25, .12); reveal($('#h2'), t, hook.start + .9, .1);
  const pr = scene.promise;
  reveal($('#pr1'), t, sentence(pr, 0), .08); reveal($('#pr2'), t, sentence(pr, 1), .1);
  document.querySelectorAll('.tile').forEach((tile, i) => {
    const local = t - pr.start, col = i % 3, row = Math.floor(i / 3);
    tile.style.transform = 'translate(' + (80 + col * 400 + Math.sin(i * 1.7) * 30 - local * (14 + i * 4)) + 'px,' + (90 + row * 330 + local * (i % 2 ? 8 : -8)) + 'px) rotate(' + (i % 2 ? -3 : 3) + 'deg)';
  });
  const rv = scene.reveal, rl = t - rv.start;
  $('#rv-sun').style.top = (720 - outCubic(prog(t, rv.start, rv.start + 2.4)) * 560) + 'px';
  $('#rv-sun').style.opacity = .95;
  const lg = outBack(prog(t, rv.start + .3, rv.start + 1));
  $('#rv-logo').style.transform = 'scale(' + lg + ')'; $('#rv-logo').style.opacity = clamp(lg);
  reveal($('#rv-name'), t, rv.start + .6, .12, .7); reveal($('#rv-tag'), t, sentence(rv, 1), .05);
  for (const name of Object.keys(COPY)) laptopScene(name, t);
  chips.forEach((chip, i) => { const q = outBack(prog(t, scene.today.start + 1.2 + i * T.beat, scene.today.start + 1.5 + i * T.beat));
    Object.assign(chip.style, { left: 78 + i * 128 + 'px', top: 420 + 'px', opacity: clamp(q * 1.3), transform: 'scale(' + (.6 + .4 * q) + ')' }); });
  steps.forEach((step, i) => { const q = outCubic(prog(t, sentence(scene.dispense, i), sentence(scene.dispense, i) + .5));
    Object.assign(step.style, { top: 400 + i * 70 + 'px', opacity: q, transform: 'translateX(' + (1 - q) * -30 + 'px)' }); });
  const ps = scene.print; reveal($('#print .head'), t, ps.start + .15, .07); $('#print .kick').style.opacity = prog(t, ps.start, ps.start + .4);
  const pq = outCubic(prog(t, ps.start, ps.start + .9));
  $('#print .paper').style.transform = 'translateY(' + ((1 - pq) * 300 - (t - ps.start) * 14) + 'px) rotate(' + (-5 + pq * 2) + 'deg)';
  const ph = scene.phone; reveal($('#phone .head'), t, ph.start + .15, .07); $('#phone .kick').style.opacity = prog(t, ph.start, ph.start + .4);
  [['#ph-a', 0], ['#ph-b', .25]].forEach(([id, delay]) => { const q = outCubic(prog(t, ph.start + delay, ph.start + delay + .8));
    $(id).style.transform = 'translateY(' + ((1 - q) * 520 + 90 - (t - ph.start) * 6) + 'px) rotate(' + (id === '#ph-a' ? -4 : 4) * q + 'deg)'; });
  const mo = scene.montage, step = T.beat / 2, index = Math.floor((t - mo.start) / step);
  if (t >= mo.start && t < mo.end) {
    const word = MONTAGE[Math.min(MONTAGE.length - 1, index)], local = (t - mo.start - index * step) / step;
    $('#flash').textContent = word; $('#flash').style.opacity = index >= MONTAGE.length - 1 ? 1 : clamp(1.6 - local);
    $('#flash').style.transform = 'scale(' + (1.06 - .06 * outCubic(clamp(local * 2))) + ')';
    $('#flash').style.color = index >= MONTAGE.length - 1 ? '#f7ae3e' : '#f4efe6';
  }
  const en = scene.end;
  $('#en-sun').style.top = (600 - outCubic(prog(t, en.start, en.start + 2.2)) * 520) + 'px';
  const el = outBack(prog(t, en.start + .2, en.start + .9));
  $('#en-logo').style.transform = 'scale(' + el + ')'; $('#en-logo').style.opacity = clamp(el);
  reveal($('#en-name'), t, en.start + .45, .12, .7); reveal($('#en-line'), t, sentence(en, 1), .08); reveal($('#en-small'), t, sentence(en, 1) + 1.2, .05);
  const out = prog(t, T.total - 1.2, T.total - .1); document.body.style.opacity = Math.min(fadeIn, 1 - out);
};
</script></body></html>`;
}

export async function renderPitch(browser, { timeline, boxes, stillsDir, logo, output, ffmpeg = 'ffmpeg', fps = 30 }) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
    const page = await context.newPage();
    const html = stageHtml(timeline, boxes);
    await page.route('http://film.local/**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
        const file = url.pathname === '/film-assets/logo.png' ? logo : join(stillsDir, url.pathname.replace('/film-assets/', ''));
        return route.fulfill({ body: await readFile(file), contentType: file.endsWith('.png') ? 'image/png' : 'image/jpeg' });
    });
    await page.goto('http://film.local/');
    // Decode every still up front so no frame is rendered before its image.
    await page.evaluate(async names => { await document.fonts.ready; await Promise.all(names.map(name => { const image = new Image(); image.src = '/film-assets/' + name; return image.decode(); })); },
        ['logo.png', ...['overview', 'today', 'consult', 'visits', 'dispense', 'followups', 'print', 'phone-today', 'phone-patient'].map(name => name + '.jpg')]);
    const encoder = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
        '-vf', 'scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', output], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((resolve, reject) => encoder.on('exit', code => code === 0 ? resolve() : reject(new Error('pitch encode failed'))));
    const frames = Math.ceil(timeline.total * fps);
    for (let i = 0; i < frames; i += 1) {
        await page.evaluate(t => window.render(t), i / fps);
        const jpeg = await page.screenshot({ type: 'jpeg', quality: 93 });
        if (!encoder.stdin.write(jpeg)) await new Promise(resolve => encoder.stdin.once('drain', resolve));
        if (i % 300 === 0) console.log(`[pitch] frame ${i}/${frames}`);
    }
    encoder.stdin.end();
    await done;
    await context.close();
}

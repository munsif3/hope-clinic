// The "director": an overlay layer injected into the live app (a gliding
// cursor, spotlights, captions and time-of-day chapter cards) and a recorder
// that streams Chrome's own compositor frames straight into ffmpeg.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';

// ------------------------------------------------------------ in-page layer

export function overlayScript() {
  if (window.__film || window.top !== window) return;
  const css = `
  #film-root{position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;}
  #film-root *{box-sizing:border-box}
  .film-cursor{position:absolute;left:0;top:0;width:26px;height:26px;transform:translate(640px,420px);transition:transform .6s cubic-bezier(.22,.61,.36,1);filter:drop-shadow(0 3px 5px rgba(7,24,30,.35));opacity:0}
  .film-cursor.on{opacity:1}
  .film-ripple{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #14b8a6;animation:film-ripple .55s ease-out forwards}
  @keyframes film-ripple{from{transform:scale(.25);opacity:1}to{transform:scale(1.35);opacity:0}}
  .film-spot{position:absolute;border-radius:14px;box-shadow:0 0 0 3px #14b8a6,0 0 0 9px rgba(20,184,166,.22),0 0 0 200vmax rgba(9,26,33,.38);opacity:0;transition:opacity .35s ease, left .35s ease, top .35s ease, width .35s ease, height .35s ease}
  .film-spot.on{opacity:1}
  .film-tag{position:absolute;max-width:340px;padding:7px 12px 8px;border-radius:10px;background:#0b3b3f;color:#e9fbf7;font-size:13px;font-weight:600;line-height:1.3;box-shadow:0 10px 30px rgba(4,24,28,.35);opacity:0;transform:translateY(6px);transition:opacity .3s ease .15s, transform .3s ease .15s}
  .film-tag.on{opacity:1;transform:none}
  .film-tag:before{content:"";position:absolute;left:18px;width:10px;height:10px;background:#0b3b3f;transform:rotate(45deg)}
  .film-tag.below:before{top:-4px}.film-tag.above:before{bottom:-4px}
  .film-caption{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);width:min(860px,calc(100vw - 48px));padding:10px 18px 12px;border-radius:14px;background:rgba(10,30,36,.86);backdrop-filter:blur(6px);color:#fff;opacity:0;transition:opacity .35s ease}
  .film-caption.on{opacity:1}
  .film-caption small{display:block;color:#7fe3d2;font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;margin-bottom:2px}
  .film-caption p{margin:0;font-size:15.5px;line-height:1.42;color:#f2fbf9}
  .film-mark{position:absolute;right:14px;top:10px;padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.82);border:1px solid rgba(15,118,110,.2);color:#35524e;font-size:10.5px;font-weight:600;letter-spacing:.02em}
  .film-card{position:absolute;inset:0;opacity:0;transition:opacity .6s ease;overflow:hidden;color:#12302e}
  .film-card.on{opacity:1}
  .film-card .sky{position:absolute;inset:0;transition:background 1.6s ease}
  .film-card .grain{position:absolute;inset:0;opacity:.35;background-image:radial-gradient(rgba(60,40,10,.07) 1px,transparent 1px);background-size:3px 3px}
  .film-card svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:100%}
  .film-card .copy{position:absolute;left:92px;top:118px;max-width:720px}
  .film-card .kicker{font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;opacity:.7}
  .film-card .clock{font-family:Georgia,serif;font-size:112px;line-height:1;letter-spacing:-.03em;margin:14px 0 4px;font-variant-numeric:lining-nums}
  .film-card h1{font-family:Georgia,serif;font-weight:400;font-size:48px;line-height:1.08;margin:6px 0 14px;letter-spacing:-.015em}
  .film-card p{font-size:19px;line-height:1.5;margin:0;opacity:.82;max-width:600px}
  .film-card .rise{opacity:0;transform:translateY(18px);transition:opacity .7s ease, transform .9s cubic-bezier(.2,.7,.2,1)}
  .film-card.on .rise{opacity:1;transform:none}
  .film-card.on .rise.d1{transition-delay:.15s}.film-card.on .rise.d2{transition-delay:.3s}.film-card.on .rise.d3{transition-delay:.45s}
  .film-card .agenda{position:absolute;right:84px;top:112px;width:360px;list-style:none;margin:0;padding:0}
  .film-card .agenda li{display:flex;gap:14px;align-items:baseline;padding:7px 0;border-bottom:1px solid rgba(18,48,46,.12);font-size:14.5px}
  .film-card .agenda b{font-family:Georgia,serif;font-weight:400;font-size:15px;width:52px;opacity:.65}
  .film-card .agenda li.now{font-weight:700}.film-card .agenda li.now b{opacity:1;color:#0f766e}
  .film-card .steps{position:absolute;left:92px;right:92px;bottom:92px;display:flex;gap:10px}
  .film-card .steps div{flex:1;padding:14px 12px;border-radius:14px;background:rgba(255,255,255,.55);border:1px solid rgba(18,48,46,.1);font-size:13.5px;line-height:1.35}
  .film-card .steps div i{display:block;font-style:normal;font-family:Georgia,serif;font-size:22px;color:#0f766e;margin-bottom:4px}
  `;
  const style = document.createElement('style'); style.textContent = css;
  const root = document.createElement('div'); root.id = 'film-root'; root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '<div class="film-card"><div class="sky"></div><div class="grain"></div><div class="card-body"></div></div>' +
    '<div class="film-spot"></div><div class="film-tag"></div><div class="film-caption"><small></small><p></p></div><div class="film-mark">Demonstration · fictional patients</div>' +
    '<svg class="film-cursor" viewBox="0 0 26 26"><path d="M4 2.5v19.2l5.3-5 3.4 7.6 3.4-1.5-3.3-7.4h7.2z" fill="#fff" stroke="#10302f" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const $ = selector => root.querySelector(selector);
  let target = null, tagText = '';
  function track() {
    const spot = $('.film-spot'), tag = $('.film-tag');
    if (target && target.isConnected) {
      const r = target.getBoundingClientRect(), pad = 6;
      Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
      if (tagText) {
        const below = r.bottom + 70 < innerHeight - 110;
        tag.className = 'film-tag on ' + (below ? 'below' : 'above');
        tag.style.left = Math.max(12, Math.min(innerWidth - 352, r.left)) + 'px';
        tag.style.top = (below ? r.bottom + 14 : r.top - tag.offsetHeight - 14) + 'px';
      }
    }
    requestAnimationFrame(track);
  }
  const install = () => { if (!document.body) return; document.head.append(style); document.body.append(root); track(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  window.__film = {
    cursor(x, y, ms) { const c = $('.film-cursor'); c.classList.add('on'); c.style.transitionDuration = ms + 'ms'; c.style.transform = 'translate(' + (x - 4) + 'px,' + (y - 2) + 'px)'; },
    hideCursor() { $('.film-cursor').classList.remove('on'); },
    ripple(x, y) { const r = document.createElement('div'); r.className = 'film-ripple'; r.style.left = x + 'px'; r.style.top = y + 'px'; root.append(r); setTimeout(() => r.remove(), 700); },
    spot(element, label) { target = element; tagText = label || ''; $('.film-spot').classList.add('on'); const tag = $('.film-tag'); tag.textContent = tagText; if (!tagText) tag.className = 'film-tag'; },
    unspot() { target = null; tagText = ''; $('.film-spot').classList.remove('on'); $('.film-tag').className = 'film-tag'; },
    caption(kicker, text) { const c = $('.film-caption'); $('.film-caption small').textContent = kicker || ''; $('.film-caption p').textContent = text || ''; c.classList.toggle('on', Boolean(text)); },
    card(html, sky) { const card = $('.film-card'); $('.card-body').innerHTML = html; $('.sky').style.background = sky; card.classList.remove('on'); void card.offsetWidth; card.classList.add('on'); },
    sky(value) { $('.sky').style.background = value; },
    sun(x, y) { const s = root.querySelector('#film-sun'); if (s) s.setAttribute('transform', 'translate(' + x + ',' + y + ')'); },
    uncard() { $('.film-card').classList.remove('on'); setTimeout(() => { if (!$('.film-card').classList.contains('on')) $('.card-body').innerHTML = ''; }, 800); },
    lift(px) { $('.film-caption').style.bottom = 22 + px + 'px'; },
    mark(on) { $('.film-mark').style.opacity = on ? 1 : 0; },
  };
}

// ------------------------------------------------------------ recorder

export class Recorder {
    constructor(page, output, { fps = 30, ffmpeg = 'ffmpeg' } = {}) {
        Object.assign(this, { page, output, fps, ffmpeg, written: 0, last: null });
    }

    async start() {
        this.encoder = spawn(this.ffmpeg, ['-y', '-loglevel', 'warning', '-f', 'image2pipe', '-framerate', String(this.fps), '-c:v', 'mjpeg', '-i', '-',
            '-vf', 'scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-r', String(this.fps), this.output],
        { stdio: ['pipe', 'ignore', 'pipe'] });
        this.encoder.stderr.pipe(createWriteStream(this.output + '.log'));
        this.encoder.stdin.on('error', error => { this.failure = error; });
        this.done = new Promise((resolve, reject) => this.encoder.on('exit', (code, signal) => code === 0 ? resolve()
            : reject(new Error(`ffmpeg capture stopped (code ${code}, signal ${signal}) after ${this.written} frames; see ${this.output}.log`))));
        this.done.catch(error => { this.failure = error; });
        this.cdp = await this.page.context().newCDPSession(this.page);
        this.cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
            this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
            const at = (metadata.timestamp ?? Date.now() / 1000) - this.t0;
            this.fill(at);
            this.last = Buffer.from(data, 'base64');
        });
        this.t0 = Date.now() / 1000;
        await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    }

    now() { return Date.now() / 1000 - this.t0; }

    fill(seconds) {
        const target = Math.floor(seconds * this.fps);
        while (this.last && this.written < target) {
            const frame = this.last;
            this.written += 1;
            this.encoder.stdin.write(frame); // Node buffers if ffmpeg falls briefly behind
        }
    }

    async stop() {
        this.fill(this.now());
        await this.cdp.send('Page.stopScreencast').catch(() => {});
        this.encoder.stdin.end();
        await this.done;
        return this.written / this.fps;
    }
}

// ------------------------------------------------------------ director

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export class Director {
    constructor(page, recorder, narration) {
        Object.assign(this, { page, recorder, narration, voice: [], effects: [], chapters: [], kicker: '', captionText: '', cursorAt: { x: 640, y: 420 } });
    }

    at() { return this.recorder.now(); }
    sound(name, gain, extra = {}) { this.effects.push({ name, at: this.at(), gain, ...extra }); }

    async layer(fn, arg) { // page.evaluate takes one argument; pass arrays for several
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                await this.page.waitForFunction(() => window.__film && document.getElementById('film-root'), null, { timeout: 8000, polling: 200 });
                return await this.page.evaluate(fn, arg);
            } catch (error) {
                if (!/context was destroyed|navigation|Timeout/i.test(error.message) || attempt === 2) throw error;
                await this.page.waitForLoadState('domcontentloaded').catch(() => {});
            }
        }
    }

    // Re-applies persistent overlay state after a full page load.
    async restore() {
        await this.layer(([k, t, c]) => { window.__film.caption(k, t); window.__film.cursor(c.x, c.y, 0); }, [this.kicker, this.captionText, this.cursorAt]);
    }

    async goto(path) {
        await this.page.goto(new URL(path, this.base).href);
        await this.restore();
    }

    chapter(title) { this.chapters.push({ title, at: this.at() }); }

    // Speaks a narration clip and drives captions sentence by sentence.
    // Returns a promise that resolves when the voice has finished.
    say(id, { lead = 0.2 } = {}) {
        const clip = this.narration[id];
        if (!clip) throw new Error(`Missing narration: ${id}`);
        const start = this.at() + lead;
        this.voice.push({ id, at: start });
        const sentences = clip.captions;
        sentences.forEach(({ text, start: offset }) => setTimeout(() => {
            this.captionText = text;
            this.layer(([k, t]) => window.__film.caption(k, t), [this.kicker, text]).catch(() => {});
        }, (lead + offset) * 1000));
        return wait((lead + clip.duration) * 1000);
    }

    async clearCaption() { this.captionText = ''; await this.layer(() => window.__film.caption('', '')); }

    async box(target) {
        const locator = target.first ? target.first() : target;
        await locator.waitFor({ state: 'visible' });
        await locator.evaluate(element => {
            const r = element.getBoundingClientRect();
            if (r.top < 70 || r.bottom > innerHeight - 110) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        await wait(450);
        return locator.boundingBox();
    }

    async glide(target, { dx = 0.5, dy = 0.5 } = {}) {
        const box = target.x != null ? { x: target.x, y: target.y, width: 0, height: 0 } : await this.box(target);
        const x = box.x + box.width * dx, y = box.y + box.height * dy;
        const distance = Math.hypot(x - this.cursorAt.x, y - this.cursorAt.y);
        const ms = Math.round(Math.min(950, Math.max(320, distance * 1.1)));
        this.cursorAt = { x, y };
        await this.layer(([px, py, t]) => window.__film.cursor(px, py, t), [x, y, ms]);
        await wait(ms + 60);
        return { x, y };
    }

    async click(target, options = {}) {
        const locator = target.first ? target.first() : target;
        const point = await this.glide(locator, options);
        await this.layer(([x, y]) => window.__film.ripple(x, y), [point.x, point.y]);
        this.sound('click', 0.35);
        await locator.click(options.force ? { force: true } : {});
        await wait(options.after ?? 350);
    }

    async type(target, text, { delay = 42, clear = true } = {}) {
        const locator = target.first ? target.first() : target;
        await this.click(locator, { after: 120 });
        if (clear) await locator.fill('');
        const start = this.at();
        [...text].forEach((_, i) => { if (i % 2 === 0) this.effects.push({ name: 'key', at: start + i * delay / 1000, gain: 0.12, seed: i }); });
        await locator.pressSequentially(text, { delay });
        await wait(200);
    }

    async choose(target, value) {
        const locator = target.first ? target.first() : target;
        await this.click(locator, { after: 100 });
        await locator.selectOption(value);
        await wait(300);
    }

    async spot(target, label = '') {
        const locator = target.first ? target.first() : target;
        await this.box(locator);
        const handle = await locator.elementHandle();
        await this.layer(([element, text]) => window.__film.spot(element, text), [handle, label]);
        await wait(400);
    }

    async unspot() { await this.layer(() => window.__film.unspot()); await wait(250); }

    async scrollBy(pixels, ms = 900) {
        await this.page.evaluate(([y]) => window.scrollBy({ top: y, behavior: 'smooth' }), [pixels]);
        await wait(ms);
    }

    async scrollTop() { await this.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await wait(700); }
    async hide() { await this.layer(() => window.__film.hideCursor()); }
    hold(seconds) { return wait(seconds * 1000); }
}

// Biofilm Brawl on the big screen: the game the room plays on their phones while the Questions slide is up.
// The slide marked ::arena turns it on. This file draws the whole board, the top five, the player count and
// the join code over that slide. The server runs the game (server/arena.js); this screen only shows it.
// Everything made here is taken down again when the presenter leaves the slide.
import * as R from '/arena-rules.js';
import { STEP, Clock, World, Food, Fx, tint, drawBlob, drawName, nameWidth, drawCrown, covered, drawGround, drawFood, drawLane, drawBrush, clock as mmss } from '/arena-kit.js';

const { W, H, HZ } = R;
const TITLE = 'Biofilm Brawl';
const CSS = `
#slide.arena-on .inner h1 { transition: margin-top .55s cubic-bezier(.2,.9,.2,1), font-size .55s cubic-bezier(.2,.9,.2,1); margin-top: -70px; font-size: 76px; }
#slide.arena-on .pageno, #slide.arena-on .foot { opacity: 0; }
#arena { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity .45s; font-family: 'Outfit', system-ui, sans-serif; color: #111; line-height: 1.2; }
#arena.on { opacity: 1; }
#arena .a-board { position: absolute; left: 60px; top: 150px; border-radius: 26px; overflow: hidden; background: #FBF7EF; box-shadow: 0 0 0 4px #111, 0 16px 44px rgba(0,0,0,.14); }
#arena .a-board canvas { display: block; width: 100%; height: 100%; }
#arena .a-side { position: absolute; right: 48px; top: 40px; width: 340px; transform-origin: 100% 0; display: flex; flex-direction: column; }
#arena .a-title { font-family: 'Bungee', Impact, sans-serif; font-size: 50px; line-height: 1; color: #F57518; letter-spacing: .01em; }
#arena .a-tag { font-size: 23px; font-weight: 600; color: #666; margin-top: 8px; }
#arena .a-rules { list-style: none; margin: 20px 0 0; padding: 0; font-size: 25px; font-weight: 600; }
#arena .a-rules li { display: flex; align-items: center; gap: 14px; margin: 0 0 9px; }
#arena .a-rules svg { flex: none; width: 34px; height: 34px; }
#arena .a-round { display: flex; justify-content: space-between; align-items: baseline; margin-top: 20px; }
#arena .a-rn { font-size: 24px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #666; }
#arena .a-time { font-family: 'Bungee', Impact, sans-serif; font-size: 46px; line-height: 1; font-variant-numeric: tabular-nums; }
#arena .a-time.hot { color: #F57518; }
#arena .a-bar { height: 10px; border-radius: 99px; background: #e6e6e6; overflow: hidden; margin-top: 8px; }
#arena .a-bar i { display: block; height: 100%; width: 100%; background: #FF8C28; transform-origin: 0 50%; }
#arena .a-h { font-size: 20px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #666; margin: 24px 0 6px; }
#arena .a-top { list-style: none; margin: 0; padding: 0; }
#arena .a-top li { display: flex; align-items: center; gap: 11px; height: 44px; font-size: 28px; font-weight: 800; border-top: 2px solid #eee; }
#arena .a-top li.none { color: #bbb; font-weight: 600; }
#arena .a-top .n { font-family: 'Bungee', Impact, sans-serif; font-size: 22px; color: #999; width: 22px; }
#arena .a-top .c { flex: none; width: 24px; height: 24px; border-radius: 50%; border: 3px solid #111; }
#arena .a-top .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#arena .a-top .sz { font-weight: 600; color: #666; font-variant-numeric: tabular-nums; }
#arena .a-join { display: flex; gap: 16px; align-items: center; margin-top: 22px; }
#arena .a-qr { flex: none; width: 172px; height: 172px; padding: 7px; border: 4px solid #111; border-radius: 16px; background: #fff; }
#arena .a-qr svg { display: block; width: 100%; height: 100%; }
#arena .a-scan { font-size: 27px; font-weight: 800; line-height: 1.1; }
#arena .a-count { font-size: 22px; font-weight: 600; color: #666; margin-top: 12px; }
#arena .a-count b { display: block; font-family: 'Bungee', Impact, sans-serif; font-size: 44px; line-height: 1; color: #111; font-weight: 400; }
#arena .a-url { font-size: 17px; font-weight: 600; color: #666; margin-top: 10px; word-break: break-all; line-height: 1.25; }
`;
const ICONS = {
  sugar: '<svg viewBox="0 0 34 34"><path d="M17 4 30 17 17 30 4 17Z" fill="#fff" stroke="#111" stroke-width="3" stroke-linejoin="round"/><path d="M11 17l6-6" stroke="#bbb" stroke-width="2.4" stroke-linecap="round"/></svg>',
  blob: '<svg viewBox="0 0 34 34"><path d="M17 3c5 0 7 2 9 4s5 4 5 9-2 7-4 9-5 6-10 6-7-3-9-5-5-4-5-9 2-7 4-9 5-5 10-5Z" fill="#FF8C28" stroke="#111" stroke-width="3" stroke-linejoin="round"/><circle cx="13" cy="15" r="2.2" fill="#8a4a12"/><circle cx="20" cy="20" r="2.6" fill="#8a4a12"/><circle cx="21" cy="12" r="1.8" fill="#8a4a12"/></svg>',
  brush: '<svg viewBox="0 0 34 34"><rect x="2" y="13" width="21" height="8" rx="3" fill="#FF8C28" stroke="#111" stroke-width="2.6"/><rect x="17" y="8" width="15" height="18" rx="5" fill="#fff" stroke="#111" stroke-width="2.6"/><circle cx="22" cy="14" r="1.9" fill="#111"/><circle cx="27" cy="14" r="1.9" fill="#111"/><circle cx="22" cy="20" r="1.9" fill="#111"/><circle cx="27" cy="20" r="1.9" fill="#111"/></svg>',
};

export class HostArena {
  // slideEl: the slide's box. send: sends one message to the server. state: gives the server's last game state (for the join code).
  // ready: says whether the plain deck is on show (not the game show, and not a slide change still playing out).
  constructor({ slideEl, send, state, ready }) {
    this.slideEl = slideEl; this.send = send; this.state = state; this.ready = ready || (() => true); this.gate = null;
    this.wanted = false; this.live = false; this.root = null; this.killTimer = null; this.asks = [];
    this.frame = this.frame.bind(this); this.layout = this.layout.bind(this);
  }
  // Called whenever the deck moves: on is true while the ::arena slide is up.
  want(on) {
    on = !!on;
    clearInterval(this.gate); this.gate = null;
    if (on && !this.ready()) { // the deck is still busy (say, the dominoes are crashing onto this slide): start as soon as it is done
      this.gate = setInterval(() => { if (this.ready()) { clearInterval(this.gate); this.gate = null; this.turn(true); } }, 200);
      on = false;
    }
    this.turn(on);
  }
  turn(on) {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) this.start(); else this.stop();
  }
  // The link to the server came up (or came back).
  online() {
    clearTimeout(this.offTimer);
    if (this.wanted) { this.send({ type: 'arena', on: true }); this.send(['hi', 'host']); return; }
    // A page that loads on some other slide makes sure no game is left running from before (say, after a reload).
    // It waits a moment first, so a reload on the Questions slide itself keeps its round.
    this.offTimer = setTimeout(() => { if (!this.wanted && !this.gate) this.send({ type: 'arena', on: false }); }, 1500);
  }
  // Every message from the server passes here. Returns true if it was the arena's.
  msg(m) {
    if (Array.isArray(m)) { if (this.live) this.packet(m); return true; }
    if (!m || m.type !== 'arena') return false;
    if (m.k === 'stats') { for (const f of this.asks.splice(0)) f(m.stats); return true; }
    if (!this.live) return true;
    if (m.k === 'on') this.begin(m);
    else if (m.k === 'off') { clearTimeout(this.reTimer); this.reTimer = setTimeout(() => this.online(), 500); } // something else stopped it: ask again
    else if (m.k === 'ros') { for (const [id, name, tn] of m.add) this.roster.set(id, { name, tint: tn }); for (const id of m.del) this.roster.delete(id); }
    else if (m.k === 'food') this.food.set(m.food);
    else if (m.k === 'round') { this.round = m.round; this.brush = m.brush; if (m.food) this.food.set(m.food); this.paintRound(); }
    else if (m.k === 'brush') this.brush = m.b;
    return true;
  }
  ask() { return new Promise((res) => { this.asks.push(res); this.send(['?']); }); } // the server's own numbers, for testing

  // ------------------------------------------------------------ up and down
  start() {
    clearTimeout(this.killTimer); if (this.root) this.destroy();
    if (!document.getElementById('arena-css')) { const st = document.createElement('style'); st.id = 'arena-css'; st.textContent = CSS; document.head.append(st); }
    const root = this.root = document.createElement('div'); root.id = 'arena';
    root.innerHTML = `<div class="a-board"><canvas></canvas></div>
      <div class="a-side">
        <div class="a-title">Biofilm<br>Brawl</div>
        <div class="a-tag">Play it on your phone</div>
        <ul class="a-rules"><li>${ICONS.sugar}Eat sugar to grow</li><li>${ICONS.blob}Swallow smaller plaque</li><li>${ICONS.brush}Dodge the toothbrush</li></ul>
        <div class="a-round"><span class="a-rn">Round 1</span><span class="a-time">0:00</span></div>
        <div class="a-bar"><i></i></div>
        <div class="a-h">Top five</div>
        <ol class="a-top">${'<li class="none"><span class="n"></span><span class="c"></span><span class="nm"></span><span class="sz"></span></li>'.repeat(5)}</ol>
        <div class="a-join"><div class="a-qr"></div><div><div class="a-scan">Scan<br>to play</div><div class="a-count"><b>0</b>playing</div></div></div>
        <div class="a-url"></div>
      </div>`;
    this.slideEl.append(root);
    this.q = (s) => root.querySelector(s);
    this.canvas = this.q('canvas'); this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.rows = [...root.querySelectorAll('.a-top li')];
    this.clock = new Clock(); this.world = new World(); this.food = new Food(); this.fx = new Fx();
    this.roster = new Map(); this.list = []; this.put = []; this.events = []; this.round = null; this.brush = null; this.top = []; this.count = 0; this.lastQr = null;
    this.perfData = { n: 0, draw: 0, drawMax: 0, gap: 0, gapMax: 0, over20: 0 }; this.lastNow = 0; this.lastSide = 0;
    this.live = true;
    addEventListener('resize', this.layout); this.layout();
    document.fonts.load('800 30px Outfit'); document.fonts.load('40px Bungee');
    requestAnimationFrame(() => requestAnimationFrame(() => { if (this.live) { this.slideEl.classList.add('arena-on'); root.classList.add('on'); } }));
    if (new URLSearchParams(location.search).has('drive')) this.iv = setInterval(() => this.frame(performance.now()), 16); // frames from a timer, for a hidden test tab
    else this.raf = requestAnimationFrame(this.frame);
    this.online();
  }
  stop() {
    this.send({ type: 'arena', on: false });
    this.live = false; cancelAnimationFrame(this.raf); clearInterval(this.iv); this.iv = null; clearTimeout(this.reTimer); removeEventListener('resize', this.layout);
    this.slideEl.classList.remove('arena-on');
    if (this.root) { this.root.classList.remove('on'); clearTimeout(this.killTimer); this.killTimer = setTimeout(() => this.destroy(), 500); } // the board fades, then goes
  }
  destroy() {
    clearTimeout(this.killTimer); this.killTimer = null;
    if (this.canvas) { this.canvas.width = this.canvas.height = 0; } // hand the picture memory back now
    if (this.root) this.root.remove();
    this.root = this.canvas = this.ctx = this.rows = this.q = null;
    this.clock = this.world = this.food = this.fx = this.roster = this.list = this.put = this.events = this.round = this.brush = this.top = null;
  }
  layout() {
    if (!this.root) return;
    const slideH = this.slideEl.clientHeight || 1080;
    const bw = Math.max(400, Math.min(1424, (slideH - 190) * (W / H))), bh = bw * (H / W);
    const board = this.q('.a-board'); board.style.width = bw + 'px'; board.style.height = bh + 'px';
    this.q('.a-side').style.transform = `scale(${Math.min(1, (slideH - 70) / 1010)})`;
    const k = (innerWidth / 1920) * Math.min(devicePixelRatio || 1, 2); // real pixels for each slide pixel
    this.canvas.width = Math.round(bw * k); this.canvas.height = Math.round(bh * k);
    this.scale = this.canvas.width / W; this.unit = W / bw; // unit: board units in one slide pixel
  }

  // ------------------------------------------------------------ what the server says
  begin(m) {
    this.clock = new Clock(); this.world = new World(); this.fx = new Fx(); this.events = [];
    this.roster = new Map(m.roster.map(([id, name, tn]) => [id, { name, tint: tn }]));
    this.food.set(m.food); this.round = m.round; this.brush = m.brush; this.top = [];
    this.paintRound();
  }
  packet(m) {
    if (m[0] === 'h') {
      this.clock.heard(m[1], performance.now());
      this.world.feed(m[1], m[2]); this.food.delta(m[3]);
      for (let i = 0; i < m[4].length; i += 5) this.events.push([m[1], m[4][i], m[4][i + 1], m[4][i + 2], m[4][i + 3], m[4][i + 4]]);
    } else if (m[0] === 'm') {
      this.count = m[1]; this.top = m[2]; this.paintTop();
    }
  }
  paintRound() { if (this.round) this.q('.a-rn').textContent = 'Round ' + this.round.n; }
  paintTop() {
    const top = this.top;
    this.rows.forEach((li, i) => {
      const who = i * 2 < top.length ? this.roster.get(top[i * 2]) : null;
      li.classList.toggle('none', !who);
      li.children[0].textContent = who ? i + 1 : '';
      li.children[1].style.background = who ? tint(who.tint).fill : '#eee'; li.children[1].style.borderColor = who ? '#111' : '#ddd';
      li.children[2].textContent = who ? who.name : '';
      li.children[3].textContent = who ? top[i * 2 + 1] : '';
    });
    this.q('.a-count b').textContent = this.count;
  }
  paintSide(tick) { // twice a second: the clock and the join code
    const r = this.round, s = this.state() || {};
    if (r) {
      const left = r.end - tick, el = this.q('.a-time'), play = r.phase === 'play';
      el.textContent = play ? mmss(left) : '0:00'; el.classList.toggle('hot', play && left < 10 * HZ);
      this.q('.a-bar i').style.transform = `scaleX(${play ? Math.max(0, Math.min(1, left / (120 * HZ))) : 0})`;
    }
    if (s.qrSvg !== this.lastQr) { this.lastQr = s.qrSvg; this.q('.a-qr').innerHTML = s.qrSvg || ''; } // the server draws this picture
    this.q('.a-url').textContent = (s.joinUrl || '').replace(/^https?:\/\//, '');
  }

  // ------------------------------------------------------------ one picture of the board
  frame(now) {
    if (!this.live) return;
    if (!this.iv) this.raf = requestAnimationFrame(this.frame);
    const t0 = performance.now(), ctx = this.ctx, sc = this.scale, px = 1 / sc, t = now / 1000;
    const dt = Math.min(0.1, (now - this.lastNow) / 1000 || 0.016), P = this.perfData;
    if (this.lastNow) { const gap = now - this.lastNow; P.gap += gap; if (gap > P.gapMax) P.gapMax = gap; if (gap > 20) P.over20++; }
    this.lastNow = now;
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    drawGround(ctx, 0, 0, W, H, px);
    const tick = this.clock.tick(now);
    if (tick >= 0) {
      if (now - this.lastSide > 250) {
        this.lastSide = now;
        if (!this.ready()) { this.want(true); return; } // the game show has taken the screen: stand down until the deck is back
        this.paintSide(this.clock.head(now));
      }
      const list = this.world.pose(tick, this.list); list.sort((a, b) => a.r - b.r);
      const podium = this.round && this.round.phase === 'podium';
      drawLane(ctx, this.brush, tick, t);
      drawFood(ctx, this.food, 0, 0, W, H, t, px);
      for (const e of list) { const who = this.roster.get(e.id); drawBlob(ctx, e.x, e.y, e.r, e.id, t, who ? who.tint : 0, px, !!e.f); }
      // what just happened: a puff where a blob was swallowed or scrubbed
      const ev = this.events;
      while (ev.length && ev[0][0] <= tick) {
        const [, kind, id, , x, y] = ev.shift(), who = this.roster.get(id), col = who ? tint(who.tint).fill : '#999';
        if (kind === 1) this.fx.burst(x, y, col, 10, 240, 13);
        else { this.fx.burst(x, y, '#fff', 12, 300, 15, 0.7); this.fx.burst(x, y, col, kind === 2 ? 10 : 6, 260, 11); }
      }
      this.fx.draw(ctx, dt);
      drawBrush(ctx, this.brush, tick, t);
      // names, sized to read from the back of the room
      const u = this.unit, lead = this.top && this.top[0];
      const put = this.put; put.length = 0;
      for (let i = list.length - 1; i >= 0; i--) { // biggest first, so a small blob's name moves out of the way
        const e = list[i], who = this.roster.get(e.id); if (!who || podium || covered(list, i)) continue;
        const size = Math.max(22, Math.min(46, (e.r / u) * 0.5)) * u, wide = nameWidth(ctx, who.name) * size, inside = wide < e.r * 1.75;
        const x = Math.max(wide / 2 + 6, Math.min(W - wide / 2 - 6, e.x)), hw = wide / 2 + 4, hh = size * 0.55;
        const tries = inside ? [e.y] : [e.y + e.r + size * 0.72, e.y - e.r - size * 0.72, e.y + e.r + size * 1.8];
        let y = tries[0], free = false;
        for (const ty of tries) {
          if (ty < size * 0.6 || ty > H - size * 0.6) continue;
          let clash = false;
          for (let k = 0; k < put.length; k += 4) if (Math.abs(put[k] - x) < put[k + 2] + hw && Math.abs(put[k + 1] - ty) < put[k + 3] + hh) { clash = true; break; }
          if (!clash) { y = ty; free = true; break; }
        }
        y = Math.max(size * 0.6, Math.min(H - size * 0.6, y));
        // a name with no clear spot fades out until there is room, so a crowd never turns into a smear of letters
        who.la = Math.max(0, Math.min(1, (who.la || 0) + (free ? dt * 5 : -dt * 7)));
        if (free) put.push(x, y, hw, hh);
        if (who.la > 0.02) { ctx.globalAlpha = who.la; drawName(ctx, who.name, x, y, size); ctx.globalAlpha = 1; }
        if (e.id === lead) drawCrown(ctx, e.x, (free && y < e.y - e.r ? y - size * 0.6 : e.y - e.r) - 20 * u, 17 * u); // the crown sits above the name when the name sits above the blob
      }
      if (!podium) this.laneWord(ctx, tick);
      const r = this.round, head = this.clock.head(now);
      if (r && r.phase === 'play' && r.end - head < 5 * HZ && r.end - head > 0) { // the last five seconds, counted down across the board
        ctx.font = `${700}px Bungee, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(245,117,24,.2)';
        ctx.fillText(String(Math.ceil((r.end - head) / HZ)), W / 2, H / 2 + 40);
      }
      if (podium) this.drawPodium(ctx, t, head, px);
    }
    const cost = performance.now() - t0; P.n++; P.draw += cost; if (cost > P.drawMax) P.drawMax = cost;
  }
  laneWord(ctx, tick) { // while the lane warns, say what is coming, at the end it comes from
    const b = this.brush; if (!b || tick < b[5] || tick >= b[6]) return;
    const along = b[4] > 0 ? 330 : R.brushSpan(b) - 330;
    ctx.save();
    if (b[1] === 0) ctx.translate(along, b[2]); else { ctx.translate(b[2], along); ctx.rotate(-Math.PI / 2); }
    ctx.font = '84px Bungee, Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = 16; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText('TOOTHBRUSH', 0, 4);
    ctx.fillStyle = '#F57518'; ctx.fillText('TOOTHBRUSH', 0, 4);
    ctx.restore();
  }
  drawPodium(ctx, t, head, px) {
    const r = this.round, top = r.top || [];
    ctx.fillStyle = 'rgba(251,247,239,.93)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '120px Bungee, Impact, sans-serif'; ctx.fillStyle = '#F57518'; ctx.fillText('Round  ' + r.n, W / 2, 200);
    ctx.font = '600 56px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#666'; ctx.fillText('Biggest colonies', W / 2, 310);
    const Y = [530, 800, 1040], RR = [112, 88, 72], FS = [128, 100, 86];
    for (let i = 0; i < top.length && i < 3; i++) {
      const who = this.roster.get(top[i][0]); if (!who) continue;
      const y = Y[i];
      ctx.font = `${FS[i]}px Bungee, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.fillStyle = '#999'; ctx.fillText(String(i + 1), 330, y + 6);
      drawBlob(ctx, 560, y, RR[i], top[i][0], t, who.tint, px);
      if (i === 0) drawCrown(ctx, 560, y - RR[0] - 44, 46);
      let fs = FS[i]; const wide = nameWidth(ctx, who.name); if (wide * fs > 1180) fs = 1180 / wide;
      ctx.font = `800 ${fs}px Outfit, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.fillStyle = '#111'; ctx.fillText(who.name, 730, y + 4);
      ctx.font = `600 ${FS[i] * 0.6}px Outfit, system-ui, sans-serif`; ctx.textAlign = 'right'; ctx.fillStyle = '#666'; ctx.fillText('size ' + top[i][1], 2250, y + 6);
    }
    if (!top.length) { ctx.font = '600 70px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#666'; ctx.textAlign = 'center'; ctx.fillText('Scan the code to play the next round', W / 2, 760); }
    const left = Math.max(1, Math.ceil((r.end - head) / HZ));
    ctx.font = '600 58px Outfit, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#666'; ctx.fillText('Next round in ' + left, W / 2, 1330);
  }
  // Frame numbers since the last call, for testing.
  perf() {
    const P = this.perfData; if (!P || !P.n) return null;
    const out = { frames: P.n, drawMs: +(P.draw / P.n).toFixed(2), drawWorstMs: +P.drawMax.toFixed(2), frameMs: +(P.gap / Math.max(1, P.n - 1)).toFixed(2), frameWorstMs: +P.gapMax.toFixed(1), framesOver20ms: P.over20, blobs: this.list ? this.list.length : 0 };
    this.perfData = { n: 0, draw: 0, drawMax: 0, gap: 0, gapMax: 0, over20: 0 }; this.lastNow = 0;
    return out;
  }
  title() { return TITLE; }
}

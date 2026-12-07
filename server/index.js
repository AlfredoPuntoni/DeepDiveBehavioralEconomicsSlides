// Are You Smarter Than an AI? — game server
// One game at a time. The host screen runs on this laptop; phones join through the public link.
import express from 'express';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createArena } from './arena.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4747);
const HOST_KEY = process.env.HOST_KEY || '';
const QUESTIONS_FILE = process.env.QUESTIONS || path.join(ROOT, 'questions.json');

// ---------------------------------------------------------------- questions
function loadConfig() {
  const raw = JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf8'));
  const cfg = {
    title: raw.title || 'Are You Smarter Than an AI?',
    passMark: raw.passMark ?? 0.5,
    defaultSeconds: raw.defaultSeconds ?? 20,
    defaultReadSeconds: raw.defaultReadSeconds ?? 4,
    teams: {
      humans: raw.teams?.humans || 'Humans',
      ai: raw.teams?.ai || 'The AI',
    },
    teachers: Array.isArray(raw.teachers) ? raw.teachers.map(String) : [],
    lines: {
      aiIntro: raw.lines?.aiIntro || 'Never tired. Never unsure. Occasionally wrong.',
      humansIntro: raw.lines?.humansIntro || '',
      humansWin: raw.lines?.humansWin || 'Smarter than an AI. For now.',
      aiWins: raw.lines?.aiWins || 'Thank you for the training data.',
      tie: raw.lines?.tie || 'Human and machine, dead even.',
    },
    questions: [],
  };
  for (const [i, q] of (raw.questions || []).entries()) {
    if (!q.text || !Array.isArray(q.choices) || q.choices.length < 2) {
      throw new Error(`Question ${i + 1} needs "text" and at least two "choices".`);
    }
    if (!(q.answer >= 0 && q.answer < q.choices.length)) {
      throw new Error(`Question ${i + 1}: "answer" must be the position of the right choice, counting from 0.`);
    }
    const seconds = q.seconds ?? cfg.defaultSeconds;
    cfg.questions.push({
      category: q.category || '',
      text: q.text,
      choices: q.choices.slice(0, 4),
      answer: q.answer,
      seconds,
      readSeconds: q.readSeconds ?? cfg.defaultReadSeconds,
      explain: q.explain || '',
      citation: q.citation || '',
      hostLine: q.hostLine || '',
      ai: {
        answer: q.ai?.answer ?? q.answer,
        seconds: q.ai?.seconds ?? Math.min(2.5, seconds * 0.3),
        quip: q.ai?.quip || '',
      },
    });
  }
  return cfg;
}

let config = loadConfig();

// ---------------------------------------------------------------- game state
const players = new Map(); // pid -> {pid, name, score, connected, last}
let game;
let timers = [];

function clearTimers() { timers.forEach(clearTimeout); timers = []; }
function later(ms, fn) { const t = setTimeout(fn, ms); timers.push(t); return t; }

function resetGame({ keepPlayers = true } = {}) {
  clearTimers();
  config = loadConfig();
  if (!keepPlayers) players.clear();
  for (const p of players.values()) { p.score = 0; p.last = null; }
  game = {
    phase: 'lobby', // lobby | intro | question | locked | reveal | final
    qIndex: -1,
    score: { humans: 0, ai: 0 },
    history: [], // per round: 'humans' | 'ai' | 'none'
    round: null,
  };
}
resetGame();

function connectedPlayers() { return [...players.values()].filter(p => p.connected); }

function momentum() {
  const lead = game.score.humans - game.score.ai;
  let streakSide = null, streakLen = 0;
  for (let i = game.history.length - 1; i >= 0; i--) {
    const w = game.history[i];
    if (w === 'none') break;
    if (!streakSide) streakSide = w;
    if (w !== streakSide) break;
    streakLen++;
  }
  const moodFor = (side) => {
    const l = side === 'humans' ? lead : -lead;
    const hot = streakSide === side && streakLen >= 2;
    if (l >= 2 || (l >= 1 && hot)) return 'dominant';
    if (l >= 1) return 'ahead';
    if (l <= -2 || (l <= -1 && streakSide && streakSide !== side && streakLen >= 2)) return 'desperate';
    if (l <= -1) return 'behind';
    return 'even';
  };
  return { lead, streakSide, streakLen, humans: moodFor('humans'), ai: moodFor('ai') };
}

function startQuestion(index) {
  clearTimers();
  const q = config.questions[index];
  const now = Date.now();
  const opensAt = now + q.readSeconds * 1000;
  const endsAt = opensAt + q.seconds * 1000;
  game.qIndex = index;
  game.phase = 'question';
  game.round = {
    opensAt, endsAt,
    answers: new Map(), // pid -> {choice, ms}
    eligible: connectedPlayers().map(p => p.pid),
    aiBuzzed: false,
    manualChoice: null,
    result: null,
  };
  later(opensAt - now + q.ai.seconds * 1000, () => {
    if (game.phase !== 'question' || game.qIndex !== index) return;
    game.round.aiBuzzed = true;
    broadcastEvent({ type: 'aiBuzz' });
    broadcastState();
  });
  later(endsAt - now, () => lockQuestion(index));
  broadcastState();
}

function lockQuestion(index) {
  if (game.phase !== 'question' || game.qIndex !== index) return;
  clearTimers();
  game.phase = 'locked';
  game.round.aiBuzzed = true;
  broadcastState();
}

function distribution() {
  const q = config.questions[game.qIndex];
  const counts = q.choices.map(() => 0);
  for (const a of game.round.answers.values()) counts[a.choice]++;
  return counts;
}

function revealQuestion() {
  const q = config.questions[game.qIndex];
  const r = game.round;
  const voters = new Set([...r.eligible, ...r.answers.keys()]);
  let correct = 0;
  for (const pid of voters) {
    const p = players.get(pid);
    if (!p) continue;
    const a = r.answers.get(pid);
    let gained = 0;
    if (a && a.choice === q.answer) {
      correct++;
      const left = Math.max(0, 1 - a.ms / (q.seconds * 1000));
      gained = Math.round(500 + 500 * left);
    }
    p.score += gained;
    p.last = { choice: a ? a.choice : null, correct: !!a && a.choice === q.answer, gained };
  }
  let fraction, humansRight;
  if (voters.size === 0) {
    // No phones: the host types the class's answer (show of hands).
    humansRight = r.manualChoice === q.answer;
    fraction = humansRight ? 1 : 0;
  } else {
    fraction = correct / voters.size;
    humansRight = fraction > 0 && fraction >= config.passMark;
  }
  const aiRight = q.ai.answer === q.answer;
  const winner = humansRight ? 'humans' : aiRight ? 'ai' : 'none';
  const before = momentum();
  if (winner !== 'none') game.score[winner]++;
  game.history.push(winner);
  const after = momentum();
  r.result = {
    winner, humansRight, aiRight,
    fraction, correct, voters: voters.size,
    leadChanged: before.lead !== 0 && Math.sign(before.lead) === -Math.sign(after.lead),
    tied: before.lead !== 0 && after.lead === 0,
  };
  game.phase = 'reveal';
  broadcastEvent({ type: 'roundResult', ...r.result });
  broadcastState();
}

function finish() {
  game.phase = 'final';
  const lead = game.score.humans - game.score.ai;
  game.final = { winner: lead > 0 ? 'humans' : lead < 0 ? 'ai' : 'tie' };
  broadcastState();
}

function hostNext() {
  switch (game.phase) {
    case 'lobby': game.phase = 'intro'; broadcastState(); break;
    case 'intro': startQuestion(0); break;
    case 'question': lockQuestion(game.qIndex); break; // host may cut the timer short
    case 'locked': revealQuestion(); break;
    case 'reveal':
      if (game.qIndex + 1 < config.questions.length) startQuestion(game.qIndex + 1);
      else finish();
      break;
    case 'final': break;
  }
}

// ---------------------------------------------------------------- public link
let publicUrl = process.env.PUBLIC_URL || '';
let qrSvg = '';
let linkNote = 'Getting a link for phones…';

function lanUrl() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) return `http://${ni.address}:${PORT}`;
    }
  }
  return `http://localhost:${PORT}`;
}

async function setPublicUrl(url, note = '') {
  publicUrl = url;
  linkNote = note;
  qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  console.log(`\n  Phones join at: ${url}\n`);
  broadcastState();
}

// A fresh link takes about 40 seconds to work everywhere. A phone that tries it too soon
// can be told "no such site" and remember that, so the QR code waits until the link is live.
async function linkIsLive(url) {
  try {
    const host = new URL(url).hostname;
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    if (!(j.Answer && j.Answer.length)) return false;
    const page = await fetch(url + '/fonts.css', { signal: AbortSignal.timeout(6000) });
    return page.ok;
  } catch { return false; }
}
async function announceWhenLive(url, child) {
  await setPublicUrl(lanUrl(), 'Same Wi-Fi only for now. The internet link is warming up.');
  for (let i = 0; i < 30; i++) {
    if (child.exitCode !== null || child !== tunnelChild) return;
    if (await linkIsLive(url)) { tunnelDelay = 5000; return setPublicUrl(url); }
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (child === tunnelChild && child.exitCode === null) setPublicUrl(url, 'Link not confirmed. If it fails, use the room Wi-Fi.');
}

let tunnelChild = null;
let tunnelDelay = 5000;
const stopTunnel = () => { try { tunnelChild?.kill(); } catch {} };
process.on('exit', stopTunnel);
process.on('SIGINT', () => { stopTunnel(); process.exit(0); });
process.on('SIGTERM', () => { stopTunnel(); process.exit(0); });

function startTunnel() {
  if (process.env.PUBLIC_URL) return setPublicUrl(process.env.PUBLIC_URL);
  if (process.env.TUNNEL === 'off') return setPublicUrl(lanUrl(), 'Same Wi-Fi only');
  let got = false;
  let child;
  try {
    child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return setPublicUrl(lanUrl(), 'Same Wi-Fi only (no tunnel tool found)');
  }
  tunnelChild = child;
  const onData = (buf) => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !got) { got = true; announceWhenLive(m[0], child); }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  let gone = false;
  const retry = (note) => {
    if (gone) return; gone = true;
    setPublicUrl(lanUrl(), note);
    setTimeout(startTunnel, tunnelDelay);
    tunnelDelay = Math.min(60000, tunnelDelay * 2); // asking too often gets refused
  };
  child.on('error', () => { gone = true; setPublicUrl(lanUrl(), 'Same Wi-Fi only (no tunnel tool found)'); });
  child.on('exit', () => retry('Same Wi-Fi only for now. Trying again for an internet link.'));
  setTimeout(() => { if (!got && !gone) setPublicUrl(lanUrl(), 'Same Wi-Fi only (no internet link yet)'); }, 15000);
}

// ---------------------------------------------------------------- http
const app = express();
const server = http.createServer(app);

function isLocal(req) {
  const addr = req.socket.remoteAddress || '';
  const loop = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  const proxied = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['cf-ray'];
  return loop && !proxied;
}
function isHost(req, key) {
  if (HOST_KEY) return key === HOST_KEY;
  return isLocal(req);
}

app.get('/host', (req, res) => {
  if (!isHost(req, req.query.key)) return res.status(403).send('The host screen only opens on the presenter\'s laptop.');
  res.sendFile(path.join(ROOT, 'web/host/index.html'));
});
app.use('/host', express.static(path.join(ROOT, 'web/host')));
app.use('/assets', express.static(path.join(ROOT, 'web/assets')));
app.use('/deck', express.static(path.join(ROOT, 'deck'), { etag: false, maxAge: 0 }));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three')));
app.use('/fonts/bungee', express.static(path.join(ROOT, 'node_modules/@fontsource/bungee/files')));
app.use('/fonts/outfit', express.static(path.join(ROOT, 'node_modules/@fontsource/outfit/files')));
app.get('/slide.png', (req, res) => {
  const f = path.join(ROOT, 'powerpoint/slide.png');
  if (fs.existsSync(f)) res.sendFile(f); else res.status(404).end();
});
// Lets the PowerPoint watcher drive the host screen.
app.post('/control/:cmd', (req, res) => {
  if (!isHost(req, req.query.key)) return res.status(403).end();
  broadcastEvent({ type: 'control', cmd: req.params.cmd }, 'host');
  res.json({ ok: true });
});
app.get('/control/status', (req, res) => {
  if (!isHost(req, req.query.key)) return res.status(403).end();
  res.json({ phase: game.phase, hostScreens: [...sockets].filter(s => s.role === 'host').length, showStage: hostStage });
});
app.use('/', express.static(path.join(ROOT, 'web/player')));

// ---------------------------------------------------------------- sockets
const wss = new WebSocketServer({ server, path: '/ws' });
const sockets = new Set(); // {ws, role, pid}
const arena = createArena({ sockets, players }); // the Questions game (::arena); it shares only the players and the sockets
let hostStage = 'slide'; // what the host screen is showing: slide | show | done

const BAD = /\b(fuck|shit|bitch|cunt|dick|cock|pussy|nigg|fag|slut|whore|rape|penis|vagina)/i;
function cleanName(s) {
  let name = String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  if (!name || BAD.test(name.replace(/[^a-z]/gi, ''))) name = 'Player ' + Math.floor(100 + Math.random() * 900);
  return name;
}

function leaderboard() {
  return [...players.values()].sort((a, b) => b.score - a.score).map(p => ({ name: p.name, score: p.score, pid: p.pid }));
}

function baseState() {
  const q = game.qIndex >= 0 ? config.questions[game.qIndex] : null;
  const r = game.round;
  const s = {
    now: Date.now(),
    title: config.title,
    teams: config.teams,
    teachers: config.teachers,
    lines: config.lines,
    passMark: config.passMark,
    phase: game.phase,
    qIndex: game.qIndex,
    qTotal: config.questions.length,
    score: game.score,
    history: game.history,
    momentum: momentum(),
    playerCount: connectedPlayers().length,
    final: game.phase === 'final' ? game.final : null,
  };
  if (q && game.phase !== 'lobby' && game.phase !== 'intro') {
    s.question = {
      category: q.category, text: q.text, choices: q.choices,
      seconds: q.seconds, opensAt: r.opensAt, endsAt: r.endsAt,
    };
    s.answered = r.answers.size;
    s.aiBuzzed = r.aiBuzzed;
    if (game.phase === 'locked' || game.phase === 'reveal' || game.phase === 'final') {
      s.distribution = distribution();
      s.aiChoice = q.ai.answer;
      s.aiQuip = q.ai.quip;
    }
    if (game.phase === 'reveal' || game.phase === 'final') {
      s.answer = q.answer;
      s.explain = q.explain;
      s.citation = q.citation;
      s.result = r.result;
    }
  }
  return s;
}

function stateFor(sock) {
  const s = baseState();
  if (sock.role === 'host') {
    s.joinUrl = publicUrl;
    s.qrSvg = qrSvg;
    s.linkNote = linkNote;
    s.players = connectedPlayers().map(p => ({ pid: p.pid, name: p.name }));
    s.top = leaderboard().slice(0, 5).map(({ name, score }) => ({ name, score }));
    if (game.round) s.manualChoice = game.round.manualChoice;
    const q = game.qIndex >= 0 ? config.questions[game.qIndex] : null;
    if (q) s.hostLine = q.hostLine;
  } else {
    const p = players.get(sock.pid);
    if (p) {
      const board = leaderboard();
      s.me = {
        name: p.name, score: p.score,
        rank: board.findIndex(b => b.pid === p.pid) + 1,
        of: board.length,
        choice: game.round?.answers.get(p.pid)?.choice ?? null,
        last: game.phase === 'reveal' || game.phase === 'final' ? p.last : null,
      };
    }
  }
  return s;
}

function send(sock, obj) { if (sock.ws.readyState === 1) sock.ws.send(JSON.stringify(obj)); }
function broadcastState() { for (const s of sockets) send(s, { type: 'state', state: stateFor(s) }); }
function broadcastEvent(ev, role) { for (const s of sockets) if (!role || s.role === role) send(s, { type: 'event', event: ev }); }

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const wantsHost = url.searchParams.get('role') === 'host';
  const sock = { ws, role: wantsHost && isHost(req, url.searchParams.get('key')) ? 'host' : 'player', pid: null };
  if (wantsHost && sock.role !== 'host') { ws.close(4003, 'not host'); return; }
  sockets.add(sock);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(sock, { type: 'state', state: stateFor(sock) });

  ws.on('message', (data) => {
    let m; try { m = JSON.parse(String(data)); } catch { return; }
    if (Array.isArray(m)) return arena.message(sock, m); // arrays belong to the Questions game
    if (sock.role === 'host') return hostMessage(m);
    if (m.type === 'join') {
      const pid = String(m.pid || '').slice(0, 40);
      if (!pid) return;
      let p = players.get(pid);
      if (!p) {
        if (players.size >= 500) return;
        p = { pid, name: cleanName(m.name), score: 0, connected: true, last: null };
        players.set(pid, p);
        broadcastEvent({ type: 'playerJoined', name: p.name }, 'host');
      } else {
        p.connected = true;
        if (m.name) p.name = cleanName(m.name);
      }
      sock.pid = pid;
      broadcastState();
    } else if (m.type === 'answer') {
      const p = players.get(sock.pid);
      const r = game.round;
      if (!p || game.phase !== 'question' || !r) return;
      const now = Date.now();
      if (now < r.opensAt || now > r.endsAt + 300) return;
      if (r.answers.has(p.pid)) return;
      const q = config.questions[game.qIndex];
      const choice = Number(m.choice);
      if (!(choice >= 0 && choice < q.choices.length)) return;
      r.answers.set(p.pid, { choice, ms: now - r.opensAt });
      send(sock, { type: 'state', state: stateFor(sock) });
      for (const s of sockets) if (s.role === 'host') send(s, { type: 'state', state: stateFor(s) });
      // Everyone in? Close the round early.
      const live = connectedPlayers();
      if (live.length > 0 && live.every(lp => r.answers.has(lp.pid)) && r.endsAt - now > 1500) {
        const idx = game.qIndex;
        later(800, () => lockQuestion(idx));
      }
    }
  });

  ws.on('close', () => {
    sockets.delete(sock);
    if (sock.pid) {
      const still = [...sockets].some(s => s.pid === sock.pid);
      const p = players.get(sock.pid);
      if (p && !still) { p.connected = false; broadcastState(); }
    }
  });
});

function hostMessage(m) {
  if (m.type === 'next') hostNext();
  else if (m.type === 'reset') { resetGame({ keepPlayers: !m.clearPlayers }); broadcastEvent({ type: 'reset' }); broadcastState(); }
  else if (m.type === 'manual' && game.round && (game.phase === 'question' || game.phase === 'locked')) {
    game.round.manualChoice = Number(m.choice);
    broadcastState();
  } else if (m.type === 'kick') {
    players.delete(m.pid);
    for (const s of sockets) if (s.pid === m.pid) s.ws.close();
    broadcastState();
  } else if (m.type === 'stage') {
    hostStage = String(m.stage);
  } else if (m.type === 'arena') {
    arena.set(!!m.on);
  }
}

setInterval(() => {
  for (const s of sockets) {
    if (!s.ws.isAlive) { s.ws.terminate(); continue; }
    s.ws.isAlive = false;
    try { s.ws.ping(); } catch {}
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`\n  Host screen:    http://localhost:${PORT}/host${HOST_KEY ? '?key=' + HOST_KEY : ''}`);
  startTunnel();
});

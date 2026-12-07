// Pretend phones, for rehearsal:  node tools/bots.js [how many] [chance each is right, 0 to 1]
import WebSocket from 'ws';
const N = Number(process.argv[2] || 12), SKILL = Number(process.argv[3] ?? 0.6);
const URL = process.env.URL || 'ws://localhost:4747/ws';
const NAMES = ['Molar Bear', 'Flossy', 'Dr. Drill', 'Plaque Attack', 'Gum Drop', 'Canine', 'Enamel', 'Incisor', 'Wisdom', 'Bicuspid', 'Crown', 'Bridge', 'Root', 'Pulp', 'Cusp', 'Apex', 'Occlusal', 'Buccal', 'Lingual', 'Mesial', 'Distal', 'Veneer', 'Sealant', 'Scaler'];
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(URL); let answered = -1;
  ws.on('open', () => setTimeout(() => ws.send(JSON.stringify({ type: 'join', pid: 'bot-' + i, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + i : '') })), 150 * i));
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)); if (m.type !== 'state') return;
    const s = m.state;
    if (s.phase !== 'question' || answered === s.qIndex) return;
    answered = s.qIndex;
    const wait = Math.max(0, s.question.opensAt - s.now) + 300 + Math.random() * (s.question.seconds * 1000 - 600) * 0.8;
    // Bots cannot see the answer, so they guess; set BOT_ANSWERS=0,1,2,1 to let SKILL count.
    const key = (process.env.BOT_ANSWERS || '').split(',').filter(Boolean).map(Number);
    const n = s.question.choices.length, right = key[s.qIndex];
    const choice = right !== undefined && Math.random() < SKILL ? right : Math.floor(Math.random() * n);
    setTimeout(() => ws.send(JSON.stringify({ type: 'answer', choice })), wait);
  });
}
console.log(`${N} bots joining ${URL}`);

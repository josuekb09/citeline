import WebSocket from 'ws';
const ws = new WebSocket('ws://localhost:8099/voice/ws');
const out = [];
ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'setup', sessionId: 'VXtest', from: '+12025550123', callSid: 'CAtest', direction: 'inbound' }));
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: process.argv[2] ?? 'Kahu framing student engagement in higher education', last: true }));
});
ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  out.push(msg.token);
  if (msg.last) { console.log('SPOKEN>', out.join('')); ws.close(); process.exit(0); }
});
setTimeout(() => { console.log('TIMEOUT 20s, got:', out.join('')); process.exit(1); }, 20000);

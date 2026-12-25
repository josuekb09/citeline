import http from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import { env, twilioConfigured } from './env';
import { voiceRouter } from './twiml';
import { attachVoiceSocket } from './ws';

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, twilio: twilioConfigured(), websocket: Boolean(env.publicWssUrl) });
});

app.use('/voice', voiceRouter);

app.get('/', (_req, res) => {
  res.type('text/plain').send('CiteLine. POST /voice/call with {"to":"+27..."} to be called.\n');
});

app.use((_req, res) => res.status(404).json({ error: 'not_found' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
attachVoiceSocket(wss);

server.on('upgrade', (request, socket, head) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path !== '/voice/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
});

server.listen(env.port, () => {
  console.log(JSON.stringify({ tag: 'listening', port: env.port, twilio: twilioConfigured() }));
});

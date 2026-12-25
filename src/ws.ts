import type { IncomingMessage } from 'node:http';
import twilio from 'twilio';
import type { WebSocket, WebSocketServer } from 'ws';
import { env, twilioConfigured } from './env';
import { interpret } from './interpret';
import { refineReference } from './llm';
import { logTurn } from './latency';
import { sendSms } from './sms';
import { formatCitation, lookupDoi, searchReference, type SearchResult } from './tools';
import { buildVerdict, keywords, unavailableVerdict, type Candidate } from './verdict';

type Session = {
  id: string;
  from: string;
  fromTwilio: boolean;
  turn: number;
  candidates: Candidate[];
  selected?: Candidate;
  lastSpoken: string;
  startedAt: number;
};

const sessions = new Map<string, Session>();

// Twilio signs the socket handshake with the wss:// address given in the TwiML.
function signedByTwilio(request: IncomingMessage): boolean {
  if (!twilioConfigured() || !env.publicWssUrl) return false;
  const signature = String(request.headers['x-twilio-signature'] ?? '');
  return twilio.validateRequest(env.twilioAuthToken, signature, env.publicWssUrl, {});
}

function speak(socket: WebSocket, text: string, last = false): void {
  socket.send(JSON.stringify({ type: 'text', token: text, last, interruptible: true, preemptible: true }));
}

function ordinalWord(index: number): string {
  return ['first', 'second', 'third', 'fourth', 'fifth'][index] ?? String(index + 1);
}

async function handleTurn(socket: WebSocket, session: Session, spoken: string): Promise<void> {
  const started = Date.now();
  session.turn += 1;
  let intent = interpret(spoken);
  if (intent.kind === 'check') intent = await refineReference(spoken, intent);

  if (intent.kind === 'stop') {
    session.lastSpoken = 'Goodbye. Check every reference before you submit.';
    speak(socket, session.lastSpoken, true);
    return;
  }

  if (intent.kind === 'repeat') {
    speak(socket, session.lastSpoken || 'I have not checked anything yet.', true);
    return;
  }

  if (intent.kind === 'text') {
    const chosen = session.selected ?? session.candidates[0];
    if (!chosen) {
      session.lastSpoken = 'I have no record to send yet. Say a reference first.';
      speak(socket, session.lastSpoken, true);
      return;
    }
    const body = [
      formatCitation(chosen, 'apa'),
      chosen.doi ? `https://doi.org/${chosen.doi.replace(/^https?:\/\/doi\.org\//, '')}` : chosen.url ?? '',
    ].filter(Boolean).join('\n');
    // Anyone can open this socket and claim any number, so only a real call may text.
    const sent = session.fromTwilio && await sendSms(session.from, body);
    session.lastSpoken = sent
      ? 'Sent. Check your messages.'
      : 'I could not send the message. The DOI is on the record page.';
    speak(socket, session.lastSpoken, true);
    return;
  }

  if (intent.kind === 'select') {
    const index = (intent.ordinal ?? 1) - 1;
    const chosen = session.candidates[index];
    if (!chosen) {
      session.lastSpoken = 'I do not have that many records. Say the reference again.';
      speak(socket, session.lastSpoken, true);
      return;
    }
    session.selected = chosen;
    session.lastSpoken = `The ${ordinalWord(index)} one is ${chosen.title}. ${chosen.year ?? 'year unknown'}. Say text it to me and I will send the link.`;
    speak(socket, session.lastSpoken, true);
    return;
  }

  const query = intent.title ?? spoken;
  if (keywords(query).length < 2 && !intent.doi) {
    session.lastSpoken = 'I need the title. Say the author, the year and the title as you have them.';
    speak(socket, session.lastSpoken, true);
    return;
  }

  speak(socket, 'Checking Crossref. ', false);
  const keepAlive = setTimeout(() => speak(socket, 'Still checking. ', false), 3000);

  const toolStart = Date.now();
  let result: SearchResult;
  if (intent.doi) {
    const found = await lookupDoi(intent.doi);
    result = { candidates: found, answered: found.length ? ['DOI'] : [], failed: [] };
  } else {
    result = await searchReference(query);
  }
  const toolMs = Date.now() - toolStart;
  clearTimeout(keepAlive);

  // A "no record" answer is only trustworthy when the registry answered, or
  // when enough sources did. Otherwise a network failure would look like a
  // fabricated reference.
  const confident = result.answered.includes('Crossref') || result.answered.length >= 3;
  const raw = result.answered.length === 0
    ? unavailableVerdict()
    : buildVerdict({ title: query, year: intent.year, doi: intent.doi, names: intent.names }, result.candidates);
  const verdict = raw.level === 'red' && !confident ? unavailableVerdict() : raw;
  session.candidates = verdict.candidates;
  session.selected = verdict.best;
  session.lastSpoken = verdict.spoken;
  speak(socket, verdict.spoken, true);

  logTurn({
    sessionId: session.id,
    turn: session.turn,
    promptChars: spoken.length,
    toolMs,
    totalMs: Date.now() - started,
    level: verdict.level,
    sources: result.answered,
    failed: result.failed,
  });
}

export function attachVoiceSocket(wss: WebSocketServer): void {
  wss.on('connection', (socket: WebSocket, request: IncomingMessage) => {
    const fromTwilio = signedByTwilio(request);
    let session: Session | undefined;

    socket.on('message', (raw: Buffer) => {
      let message: any;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (message.type === 'setup') {
        session = {
          id: String(message.sessionId ?? 'unknown'),
          from: String(message.from ?? ''),
          fromTwilio,
          turn: 0,
          candidates: [],
          lastSpoken: '',
          startedAt: Date.now(),
        };
        sessions.set(session.id, session);
        return;
      }

      if (message.type === 'error') {
        console.error(JSON.stringify({ tag: 'relay-error', message }));
        return;
      }

      if (message.type !== 'prompt') return;
      if (!session) return;
      if (!message.last) return;

      const spoken = String(message.voicePrompt ?? '').trim();
      if (!spoken) return;
      void handleTurn(socket, session, spoken).catch((error) => {
        console.error(JSON.stringify({ tag: 'turn-failed', error: String(error) }));
        speak(socket, 'Sorry, the search failed. Try that reference again.', true);
      });
    });

    socket.on('close', () => {
      if (session) sessions.delete(session.id);
    });
  });
}

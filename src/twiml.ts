import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import twilio from 'twilio';
import { env, twilioConfigured } from './env';

export const voiceRouter = Router();

const GREETING = 'Use AI to Cite. Say a reference, and I will check whether the paper exists.';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function relayTwiml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <ConversationRelay url="${escapeXml(env.publicWssUrl)}" welcomeGreeting="${escapeXml(GREETING)}" language="en-US" interruptible="speech" dtmfDetection="true" />`,
    '  </Connect>',
    '</Response>',
  ].join('\n');
}

function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

// These routes spend Twilio credit, so they stay closed until API_TOKEN is set.
const requireToken: RequestHandler = (req, res, next) => {
  if (!env.apiToken) {
    res.status(503).json({ error: 'api_token_not_configured' });
    return;
  }
  const given = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!sameSecret(given, env.apiToken)) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  next();
};

voiceRouter.all('/incoming', (_req, res) => {
  if (!twilioConfigured() || !env.publicWssUrl) {
    res.status(503).json({ error: 'voice_not_configured', missing: ['TWILIO_*', 'PUBLIC_WSS_URL'] });
    return;
  }
  res.type('text/xml').send(relayTwiml());
});

voiceRouter.post('/call', requireToken, async (req, res) => {
  if (!twilioConfigured() || !env.publicBaseUrl) {
    res.status(503).json({ error: 'voice_not_configured' });
    return;
  }
  const to = String(req.body?.to ?? '');
  if (!/^\+[1-9]\d{6,14}$/.test(to)) {
    res.status(400).json({ error: 'bad_number', expected: 'E.164, for example +12025550123' });
    return;
  }
  try {
    const client = twilio(env.twilioAccountSid, env.twilioAuthToken);
    const call = await client.calls.create({
      to,
      from: env.twilioPhoneNumber,
      url: `${env.publicBaseUrl}/voice/incoming`,
      method: 'POST',
    });
    res.json({ sid: call.sid, status: call.status, to });
  } catch (error) {
    res.status(502).json({ error: 'call_failed', message: String(error) });
  }
});

voiceRouter.post('/text', requireToken, async (req, res) => {
  if (!twilioConfigured()) {
    res.status(503).json({ error: 'twilio_not_configured' });
    return;
  }
  const to = String(req.body?.to ?? '');
  const body = String(req.body?.body ?? '');
  if (!/^\+[1-9]\d{6,14}$/.test(to) || body.length === 0) {
    res.status(400).json({ error: 'bad_request' });
    return;
  }
  try {
    const client = twilio(env.twilioAccountSid, env.twilioAuthToken);
    const message = await client.messages.create({ to, from: env.twilioPhoneNumber, body });
    res.json({ sid: message.sid, status: message.status });
  } catch (error) {
    res.status(502).json({ error: 'sms_failed', message: String(error) });
  }
});

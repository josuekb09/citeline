# CiteLine

Check whether a scholarly reference exists, by phone.

Call a number, read a reference out loud, and hear one of three verdicts in a few seconds:

- **Green** — the reference matches a record.
- **Orange** — the paper exists, but a detail differs (author, year, DOI), and the agent says which one.
- **Red** — no record matches, so the reference is probably fabricated.

Built for the Twilio Voice AI Hackathon, Track 1 (The Voice AI Agent). Twilio carries the call; the verification logic queries Crossref, OpenAlex, Semantic Scholar, PubMed and arXiv directly.

## How it works

```
caller
  |  dials the Twilio number
  v
Twilio Conversation Relay        (speech to text, barge-in, text to speech)
  |  WebSocket: setup, prompt, error
  v
this service  --> interpret.ts        spoken reference -> { title, year, doi, names }
              --> tools.ts            Crossref + OpenAlex + Semantic Scholar + PubMed + arXiv, in parallel
              --> verdict.ts          green / orange / red, with the difference that decided it
              --> sms.ts              the DOI link, on request
```

No language model is required. The default path is deterministic, which keeps the first spoken word under a second. If `LLM_API_KEY` and `LLM_MODEL` are set, a model tidies a messy spoken reference into fields first, and the deterministic parser remains the fallback.

## Endpoints

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/health` | Service state, and whether Twilio is configured |
| GET, POST | `/voice/incoming` | Returns the Conversation Relay TwiML. Point the Twilio number here |
| POST | `/voice/call` | `{ "to": "+12025550123" }` places an outbound call that runs the same agent. Needs `API_TOKEN` |
| POST | `/voice/text` | `{ "to": "+27...", "body": "..." }` sends one SMS. Needs `API_TOKEN` |
| WS | `/voice/ws` | Conversation Relay socket: receives `setup` and `prompt`, sends `text` |

## Setup

```bash
npm install
cp .env.example .env      # fill in the Twilio values
npm start
```

The service listens on `PORT` (8080 by default).

### Environment variables

| Variable | Required | What it is |
| --- | --- | --- |
| `TWILIO_ACCOUNT_SID` | yes | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | yes | Twilio auth token |
| `TWILIO_PHONE_NUMBER` | yes | The Twilio number that answers, in E.164 |
| `PUBLIC_BASE_URL` | yes | Public HTTPS address of this service |
| `PUBLIC_WSS_URL` | yes | Public `wss://` address of `/voice/ws` |
| `API_TOKEN` | for `/voice/call` and `/voice/text` | A long random secret you choose. Those two routes stay closed until it is set |
| `CROSSREF_MAILTO` | no | Contact address for the Crossref polite pool |
| `OPENALEX_API_KEY` | no | Free key; without it OpenAlex rate-limits anonymous search |
| `SEMANTIC_SCHOLAR_API_KEY` | no | Free key; without it Semantic Scholar answers 429 under load |
| `SOURCE_TIMEOUT_MS` | no | Per-source timeout, default 6000 |
| `LLM_BASE_URL` | no | OpenAI-compatible base URL, default `https://api.openai.com/v1` |
| `LLM_API_KEY` | no | Enables the optional model pass |
| `LLM_MODEL` | no | Model name for that pass |
| `PORT` | no | Default 8080 |

### Protecting your Twilio credit

`/voice/call` and `/voice/text` spend money, so they answer only when the request carries your `API_TOKEN`:

```bash
curl -X POST https://YOUR_HOST/voice/call \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "to": "+12025550123" }'
```

Without the right token they answer 401, and without `API_TOKEN` set they answer 503. Saying "text it to me" sends an SMS only on a socket that carries a valid Twilio signature, so `PUBLIC_WSS_URL` must be exactly the address Twilio connects to.

## Twilio configuration

1. Buy a voice-capable number.
2. Set its voice webhook to `https://YOUR_HOST/voice/incoming`, method `POST`.
3. Set `PUBLIC_WSS_URL` to `wss://YOUR_HOST/voice/ws`.

Conversation Relay needs a paid Twilio account; it is not available on a trial account.

## Deploy

Render, Railway or Fly.io all work. The service needs WebSockets, so do not put it behind a proxy that strips them.

```
Build command:  npm install
Start command:  npm start
Health check:   /health
```

## Tests

```bash
npm test        # six verdict cases: green, orange on year, orange on DOI, red, weak match, similarity ranking
npm run typecheck

# with the server running on port 8099, drive a real WebSocket turn:
npm run smoke
```

## A real call

```
Agent   Use AI to Cite. Say a reference, and I will check whether the paper exists.
Caller  Kahu 2011 framing student engagement in higher education
Agent   Checking Crossref.
Agent   The paper exists, but the year: you said 2011, the record says 2013.
        The record says Framing student engagement in higher education. 2013, Studies in Higher Education.
Caller  Text it to me
Agent   Sent. Check your messages.
```

```
Caller  Ten point one zero eight zero slash zero three zero seven five zero seven nine
        point two zero one one point five nine eight five zero five
Agent   That matches a record. Framing student engagement in higher education. 2013, Studies in Higher Education.
```

## Limits, stated plainly

- A match proves the paper exists. It does not prove the paper supports the sentence it is cited for.
- The five sources are queried without API keys; Semantic Scholar and PubMed rate-limit, and the agent degrades to the sources that answered.
- The author check is cautious. It reads the name said before the year or after "by", and one name found on the record is enough, so a wrong co-author can go unnoticed.
- DOIs are never read aloud. The agent offers an SMS instead, because a spoken DOI is unusable.
- When no source answers, the agent says the databases are not answering. It never calls a reference fabricated because a network call failed.
- A red verdict needs the registry to have answered: if Crossref failed and fewer than three sources answered, the agent says it cannot check right now instead of guessing.
- No call audio is stored. The only record is one log line per turn with its timings.

## Measured on a real run

```
green   "Kahu framing student engagement in higher education"
        -> That matches a record. Framing student engagement in higher education. 2013, Studies in Higher Education.
orange  "Kahu 2011 framing student engagement in higher education"
        -> The paper exists, but the year: you said 2011, the record says 2013.
red     "Ntumba 2024 quantum entanglement in cassava farming"
        -> No record matches that reference. It may be fabricated, so check it before you cite it.
```

Those three turns came from the WebSocket path with a real Crossref, PubMed and arXiv answer. Tool time was 4.8 to 7.0 seconds from a slow network; the agent speaks a holding line at once and a second one after three seconds, so the caller never hears silence.

## Licence

MIT. Copyright 2026 Josue Kabuya Tambwe.

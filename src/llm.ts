import { env } from './env';
import type { Intent } from './interpret';

type Fields = { title?: string; year?: number; doi?: string };

/**
 * Optional refinement of a spoken reference into fields.
 * Runs only when LLM_API_KEY is set, and always falls back to the
 * deterministic interpretation on any error or timeout.
 */
export async function refineReference(spoken: string, fallback: Intent): Promise<Intent> {
  if (!env.llmApiKey || !env.llmModel) return fallback;
  try {
    const response = await fetch(`${env.llmBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.llmApiKey}`,
      },
      body: JSON.stringify({
        model: env.llmModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You extract bibliographic fields from a spoken citation. Reply with JSON only: {"title": string, "year": number|null, "doi": string|null}. Never invent a field you did not hear.',
          },
          { role: 'user', content: spoken },
        ],
      }),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return fallback;
    const data: any = await response.json();
    const parsed: Fields = JSON.parse(data?.choices?.[0]?.message?.content ?? '{}');
    return {
      ...fallback,
      title: parsed.title || fallback.title,
      year: typeof parsed.year === 'number' ? parsed.year : fallback.year,
      doi: parsed.doi || fallback.doi,
    };
  } catch {
    return fallback;
  }
}

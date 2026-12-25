export type Intent = {
  kind: 'check' | 'text' | 'repeat' | 'stop' | 'select' | 'help';
  raw: string;
  doi?: string;
  year?: number;
  title?: string;
  ordinal?: number;
};

const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, one: 1,
  second: 2, '2nd': 2, two: 2,
  third: 3, '3rd': 3, three: 3,
};

function ordinalOf(text: string): number | undefined {
  const word = text.match(/\b(first|second|third|1st|2nd|3rd|number (one|two|three))\b/)?.[0] ?? '';
  if (word.startsWith('number ')) return ORDINALS[word.replace('number ', '')];
  return ORDINALS[word];
}

export function interpret(raw: string): Intent {
  const text = raw.trim();
  const lower = text.toLowerCase();

  if (/\b(text|sms)\b/.test(lower) || (/\bsend\b/.test(lower) && /\b(me|it|link)\b/.test(lower))) {
    return { kind: 'text', raw: text };
  }
  if (/\b(repeat|again)\b/.test(lower)) return { kind: 'repeat', raw: text };
  if (/\b(stop|hang up|goodbye|bye)\b/.test(lower)) return { kind: 'stop', raw: text };

  const doi = text.match(DOI_PATTERN)?.[1];
  const yearMatch = lower.match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  const year = yearMatch ? Number(yearMatch) : undefined;
  const ordinal = ordinalOf(lower);

  if (ordinal && !doi && !year) return { kind: 'select', raw: text, ordinal };

  const title = text
    .replace(DOI_PATTERN, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(/^(check|verify|look up|search for|is there a paper|can you check)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { kind: 'check', raw: text, doi, year, title };
}

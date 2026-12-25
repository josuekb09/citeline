export type Intent = {
  kind: 'check' | 'text' | 'repeat' | 'stop' | 'select' | 'help';
  raw: string;
  doi?: string;
  year?: number;
  title?: string;
  /** Phrases where an author is usually said: before the year, or after "by". */
  names?: string[];
  ordinal?: number;
};

const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, one: 1,
  second: 2, '2nd': 2, two: 2,
  third: 3, '3rd': 3, three: 3,
};

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17',
  eighteen: '18', nineteen: '19',
};
const TENS_WORDS: Record<string, string> = {
  twenty: '2', thirty: '3', forty: '4', fifty: '5', sixty: '6', seventy: '7', eighty: '8', ninety: '9',
};
const MARK_WORDS: Record<string, string> = {
  point: '.', dot: '.', slash: '/', dash: '-', hyphen: '-', underscore: '_',
};

/** Rewrites a DOI said in words ("ten point one zero eight zero slash ...") as 10.1080/... */
function writeSpokenDoi(text: string): string {
  if (DOI_PATTERN.test(text)) return text;
  const start = text.search(/\b(ten|one zero|10)\s+(point|dot)\b|\b10\.\d{4,9}\s+slash\b/i);
  if (start < 0) return text;

  const words = text.slice(start).split(/\s+/);
  let doi = '';
  let used = 0;
  while (used < words.length) {
    const word = words[used].toLowerCase().replace(/[,.;:?!]+$/, '');
    const next = (words[used + 1] ?? '').toLowerCase().replace(/[,.;:?!]+$/, '');
    if (TENS_WORDS[word]) {
      const unit = DIGIT_WORDS[next];
      const joins = unit !== undefined && unit.length === 1 && unit !== '0';
      doi += TENS_WORDS[word] + (joins ? unit : '0');
      used += joins ? 2 : 1;
      continue;
    }
    const written = DIGIT_WORDS[word] ?? MARK_WORDS[word]
      ?? (/^\d[\d./-]*$/.test(word) || (doi.includes('/') && /^[a-z]$/.test(word)) ? word : undefined);
    if (written === undefined) break;
    doi += written;
    used += 1;
  }

  doi = doi.replace(/[./_-]+$/, '');
  if (!/^10\.\d{4,9}\/\S+$/.test(doi)) return text;
  return [text.slice(0, start).trim(), doi, ...words.slice(used)].filter(Boolean).join(' ');
}

function namePhrases(text: string): string[] {
  const phrases: string[] = [];
  const year = text.search(/\b(19\d{2}|20\d{2})\b/);
  if (year > 0) phrases.push(text.slice(0, year));
  const by = text.match(/^.*\bby\s+(.+)$/i)?.[1];
  if (by) phrases.push(by.split(/\b(?:in|from|19\d{2}|20\d{2})\b/i)[0]);
  return phrases.map((phrase) => phrase.trim()).filter(Boolean);
}

function ordinalOf(text: string): number | undefined {
  const word = text.match(/\b(first|second|third|1st|2nd|3rd|number (one|two|three))\b/)?.[0] ?? '';
  if (word.startsWith('number ')) return ORDINALS[word.replace('number ', '')];
  return ORDINALS[word];
}

export function interpret(raw: string): Intent {
  const text = writeSpokenDoi(raw.trim());
  const lower = text.toLowerCase();

  if (/\b(text|sms)\b/.test(lower) || (/\bsend\b/.test(lower) && /\b(me|it|link)\b/.test(lower))) {
    return { kind: 'text', raw: text };
  }
  if (/\b(repeat|again)\b/.test(lower)) return { kind: 'repeat', raw: text };
  if (/\b(stop|hang up|goodbye|bye)\b/.test(lower)) return { kind: 'stop', raw: text };

  const doi = text.match(DOI_PATTERN)?.[1];
  // A DOI can contain digits that look like a year, so the year is read without it.
  const withoutDoi = text.replace(DOI_PATTERN, ' ');
  const yearMatch = withoutDoi.match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  const year = yearMatch ? Number(yearMatch) : undefined;
  const ordinal = ordinalOf(lower);

  if (ordinal && !doi && !year) return { kind: 'select', raw: text, ordinal };

  const title = text
    .replace(DOI_PATTERN, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(/^(check|verify|look up|search for|is there a paper|can you check)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { kind: 'check', raw: text, doi, year, title, names: namePhrases(withoutDoi) };
}

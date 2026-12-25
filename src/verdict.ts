export type Candidate = {
  title: string;
  year?: number;
  doi?: string;
  venue?: string;
  authors: string[];
  url?: string;
  source: string;
  score: number;
};

export type Level = 'green' | 'orange' | 'red' | 'unknown';

export type Verdict = {
  level: Level;
  spoken: string;
  best?: Candidate;
  candidates: Candidate[];
  differences: string[];
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'for', 'and', 'to', 'with', 'from', 'by', 'at', 'as',
  'is', 'are', 'its', 'their', 'this', 'that', 'using', 'toward', 'towards', 'between', 'into',
  'how', 'what', 'why', 'when', 'which', 'who', 'not',
]);

export function normaliseTitle(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function keywords(input: string): string[] {
  return normaliseTitle(input)
    .split(' ')
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

export function titleSimilarity(query: string, candidateTitle: string, authors: string[] = []): number {
  const queryTokens = new Set(keywords(query));
  const titleTokens = new Set(keywords(candidateTitle));
  if (queryTokens.size === 0 || titleTokens.size === 0) return 0;

  let shared = 0;
  const unmatched: string[] = [];
  for (const token of queryTokens) {
    if (titleTokens.has(token)) shared += 1;
    else unmatched.push(token);
  }

  // A caller usually says the author too. If the only word missing from the
  // title is a word of the author list, the title itself is fully covered.
  const authorText = normaliseTitle(authors.join(' '));
  const authorExplains = unmatched.length === 1 && authorText.includes(unmatched[0]);

  const containment = authorExplains ? 1 : shared / queryTokens.size;
  const coverage = shared / titleTokens.size;
  return Math.round(Math.min(1, containment * 0.75 + coverage * 0.25) * 100) / 100;
}

// Words that surround a name in speech but are not part of it.
const NOT_NAMES = new Set([
  'check', 'verify', 'look', 'search', 'find', 'please', 'can', 'could', 'you', 'there', 'about',
  'paper', 'article', 'study', 'book', 'reference', 'citation', 'journal', 'doi', 'author', 'authors',
  'called', 'titled', 'written', 'published', 'year', 'have', 'has', 'want', 'one', 'hello', 'okay', 'yes',
  'colleagues', 'others', 'et', 'al',
]);

/**
 * Returns the author the caller said when nobody on the record has that name.
 * Says nothing when unsure: a phrase that shares a word with the title is not
 * treated as a name, and one matching name is enough.
 */
export function wrongAuthor(names: string[], candidate: Candidate): string | undefined {
  const onRecord = new Set(normaliseTitle(candidate.authors.join(' ')).split(' '));
  const inTitle = new Set(keywords(candidate.title));
  if (candidate.authors.length === 0) return undefined;

  const said: string[] = [];
  for (const phrase of names) {
    const words = keywords(phrase).filter((word) => !NOT_NAMES.has(word));
    if (words.length === 0 || words.length > 6 || words.some((word) => inTitle.has(word))) continue;
    if (words.some((word) => onRecord.has(word))) return undefined;
    said.push(words.join(' '));
  }
  return said[0];
}

export function normaliseDoi(doi: string): string {
  return doi
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/, '')
    .trim();
}

/**
 * Said when no source answered. A network failure is not evidence that a
 * reference is fabricated, so the agent must never call this red.
 */
export function unavailableVerdict(): Verdict {
  return {
    level: 'unknown',
    spoken: 'The databases are not answering right now. Nothing is wrong with your reference as far as I can tell. Try again in a moment.',
    candidates: [],
    differences: [],
  };
}

export function buildVerdict(
  query: { title?: string; year?: number; doi?: string; names?: string[] },
  candidates: Candidate[],
): Verdict {
  const best = candidates[0];
  if (!best || best.score < 0.6) {
    return {
      level: 'red',
      spoken: 'No record matches that reference. It may be fabricated, so check it before you cite it.',
      candidates,
      differences: [],
    };
  }

  const differences: string[] = [];
  const author = wrongAuthor(query.names ?? [], best);
  if (author) {
    const others = best.authors.length > 1 ? ' and others' : '';
    differences.push(`the author: I heard ${author}, the record says ${best.authors[0]}${others}`);
  }
  if (query.year && best.year && query.year !== best.year) {
    differences.push(`the year: you said ${query.year}, the record says ${best.year}`);
  }
  if (query.doi && best.doi && normaliseDoi(query.doi) !== normaliseDoi(best.doi)) {
    differences.push(`the DOI: the record has ${best.doi}`);
  }

  const exact = best.score >= 0.92 && differences.length === 0;
  const citation = `${best.title}. ${best.year ?? 'year unknown'}${best.venue ? ', ' + best.venue : ''}.`;

  if (exact) {
    return { level: 'green', spoken: `That matches a record. ${citation}`, best, candidates, differences };
  }

  return {
    level: 'orange',
    spoken: differences.length
      ? `The paper exists, but ${differences.join('; ')}. The record says ${citation}`
      : `The paper exists. The record says ${citation}`,
    best,
    candidates,
    differences,
  };
}

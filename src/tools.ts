import { arxivSearch, crossrefSearch, openalexSearch, pubmedSearch, semanticScholarSearch } from './sources';
import { normaliseTitle, titleSimilarity, type Candidate } from './verdict';

function dedupe(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const candidate of candidates) {
    const key = normaliseTitle(candidate.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

export type SearchResult = {
  candidates: Candidate[];
  answered: string[];
  failed: string[];
};

export async function searchReference(query: string): Promise<SearchResult> {
  const sources: Array<[string, () => Promise<Candidate[]>]> = [
    ['Crossref', () => crossrefSearch(query)],
    ['OpenAlex', () => openalexSearch(query)],
    ['Semantic Scholar', () => semanticScholarSearch(query)],
    ['PubMed', () => pubmedSearch(query)],
    ['arXiv', () => arxivSearch(query)],
  ];

  const settled = await Promise.allSettled(sources.map(([, run]) => run()));
  const answered: string[] = [];
  const failed: string[] = [];
  const all: Candidate[] = [];

  settled.forEach((result, index) => {
    const name = sources[index][0];
    if (result.status === 'fulfilled') {
      answered.push(name);
      all.push(...result.value);
    } else {
      failed.push(name);
    }
  });

  const scored = all
    .filter((candidate) => candidate.title)
    .map((candidate) => ({ ...candidate, score: titleSimilarity(query, candidate.title, candidate.authors) }))
    .sort((a, b) => b.score - a.score);

  return { candidates: dedupe(scored).slice(0, 5), answered, failed };
}

export async function lookupDoi(doi: string): Promise<Candidate[]> {
  const clean = doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
  try {
    const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(clean)}`, {
      headers: { 'User-Agent': 'citeline/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (response.ok) {
      const item: any = (await response.json())?.message;
      if (item) {
        return [{
          title: Array.isArray(item.title) ? item.title[0] ?? '' : item.title ?? '',
          year: Number(item.issued?.['date-parts']?.[0]?.[0]) || undefined,
          doi: item.DOI,
          venue: Array.isArray(item['container-title']) ? item['container-title'][0] : item['container-title'],
          authors: (item.author ?? []).map((a: any) => [a.given, a.family].filter(Boolean).join(' ')),
          url: item.URL,
          source: 'Crossref',
          score: 1,
        }];
      }
    }
  } catch {
    // fall through to OpenAlex
  }
  try {
    const response = await fetch(`https://api.openalex.org/works/https://doi.org/${encodeURIComponent(clean)}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (response.ok) {
      const item: any = await response.json();
      return [{
        title: item.title ?? '',
        year: Number(item.publication_year) || undefined,
        doi: clean,
        venue: item.primary_location?.source?.display_name ?? undefined,
        authors: (item.authorships ?? []).map((a: any) => a.author?.display_name).filter(Boolean),
        url: item.id,
        source: 'OpenAlex',
        score: 1,
      }];
    }
  } catch {
    // no record
  }
  return [];
}

export function formatCitation(candidate: Candidate, style: 'apa' | 'harvard' = 'apa'): string {
  const authors = candidate.authors.length
    ? candidate.authors.length === 1
      ? candidate.authors[0]
      : `${candidate.authors.slice(0, -1).join(', ')} & ${candidate.authors[candidate.authors.length - 1]}`
    : 'Unknown author';
  const year = candidate.year ? `(${candidate.year})` : '(no date)';
  const title = candidate.title.replace(/\.$/, '');
  const venue = candidate.venue ? `${candidate.venue}.` : '';
  const doi = candidate.doi ? `https://doi.org/${candidate.doi.replace(/^https?:\/\/doi\.org\//, '')}` : '';
  if (style === 'harvard') return `${authors} ${year} '${title}', ${venue} ${doi}`.replace(/\s+/g, ' ').trim();
  return `${authors} ${year}. ${title}. ${venue} ${doi}`.replace(/\s+/g, ' ').trim();
}

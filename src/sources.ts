import { env } from './env';
import type { Candidate } from './verdict';

const TIMEOUT_MS = Number(process.env.SOURCE_TIMEOUT_MS ?? 8000);

async function getJson(url: string): Promise<any> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'citeline/1.0 (scholarly reference check)' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function getText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.text();
}

function yearOf(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 1000 ? n : undefined;
}

export async function crossrefSearch(query: string): Promise<Candidate[]> {
  const mailto = env.crossrefMailto ? `&mailto=${encodeURIComponent(env.crossrefMailto)}` : '';
  const data = await getJson(
    `https://api.crossref.org/works?rows=5&query.bibliographic=${encodeURIComponent(query)}${mailto}`,
  );
  const items: any[] = data?.message?.items ?? [];
  return items.map((item) => ({
    title: Array.isArray(item.title) ? item.title[0] ?? '' : item.title ?? '',
    year: yearOf(item.issued?.['date-parts']?.[0]?.[0]),
    doi: item.DOI,
    venue: Array.isArray(item['container-title']) ? item['container-title'][0] : item['container-title'],
    authors: (item.author ?? []).map((a: any) => [a.given, a.family].filter(Boolean).join(' ')),
    url: item.URL,
    source: 'Crossref',
    score: 0,
  }));
}

export async function openalexSearch(query: string): Promise<Candidate[]> {
  const key = process.env.OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(process.env.OPENALEX_API_KEY)}` : '';
  const data = await getJson(
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per_page=5${key}`,
  );
  const results: any[] = data?.results ?? [];
  return results.map((item) => ({
    title: item.title ?? item.display_name ?? '',
    year: yearOf(item.publication_year),
    doi: item.doi ? String(item.doi).replace(/^https?:\/\/doi\.org\//, '') : undefined,
    venue: item.primary_location?.source?.display_name ?? undefined,
    authors: (item.authorships ?? []).map((a: any) => a.author?.display_name).filter(Boolean),
    url: item.id,
    source: 'OpenAlex',
    score: 0,
  }));
}

export async function semanticScholarSearch(query: string): Promise<Candidate[]> {
  const headers: Record<string, string> = { 'User-Agent': 'citeline/1.0' };
  if (process.env.SEMANTIC_SCHOLAR_API_KEY) headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY;
  const response = await fetch(
    `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=5&fields=title,year,venue,externalIds,authors`,
    { headers, signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  if (!response.ok) throw new Error(`${response.status} semantic scholar`);
  const data: any = await response.json();
  const results: any[] = data?.data ?? [];
  return results.map((item) => ({
    title: item.title ?? '',
    year: yearOf(item.year),
    doi: item.externalIds?.DOI,
    venue: item.venue || undefined,
    authors: (item.authors ?? []).map((a: any) => a.name).filter(Boolean),
    source: 'Semantic Scholar',
    score: 0,
  }));
}

export async function pubmedSearch(query: string): Promise<Candidate[]> {
  const search = await getJson(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=3&term=${encodeURIComponent(query)}`,
  );
  const ids: string[] = search?.esearchresult?.idlist ?? [];
  if (ids.length === 0) return [];
  const summary = await getJson(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`,
  );
  const result = summary?.result ?? {};
  return ids
    .map((id) => result[id])
    .filter(Boolean)
    .map((item: any) => ({
      title: String(item.title ?? '').replace(/\.$/, ''),
      year: yearOf(String(item.pubdate ?? '').slice(0, 4)),
      doi: (item.articleids ?? []).find((a: any) => a.idtype === 'doi')?.value,
      venue: item.fulljournalname || item.source,
      authors: (item.authors ?? []).map((a: any) => a.name).filter(Boolean),
      url: `https://pubmed.ncbi.nlm.nih.gov/${item.uid}/`,
      source: 'PubMed',
      score: 0,
    }));
}

export async function arxivSearch(query: string): Promise<Candidate[]> {
  const xml = await getText(
    `http://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&max_results=3`,
  );
  const entries = xml.split('<entry>').slice(1);
  return entries.map((entry) => {
    const title = (entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const published = entry.match(/<published>(\d{4})/)?.[1];
    const id = entry.match(/<id>([\s\S]*?)<\/id>/)?.[1] ?? '';
    const doi = entry.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/)?.[1];
    const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => m[1].trim());
    return {
      title,
      year: yearOf(published),
      doi,
      venue: 'arXiv',
      authors,
      url: id,
      source: 'arXiv',
      score: 0,
    };
  });
}

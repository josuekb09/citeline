import assert from 'node:assert/strict';
import test from 'node:test';
import { buildVerdict, titleSimilarity, type Candidate } from '../src/verdict';

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    title: 'Framing student engagement in higher education',
    year: 2013,
    doi: '10.1080/03075079.2011.618897',
    venue: 'Studies in Higher Education',
    authors: ['Ella R. Kahu'],
    source: 'Crossref',
    score: 1,
    ...overrides,
  };
}

test('exact match with the same year is green', () => {
  const verdict = buildVerdict(
    { title: 'framing student engagement in higher education', year: 2013 },
    [candidate({ score: 1 })],
  );
  assert.equal(verdict.level, 'green');
  assert.match(verdict.spoken, /matches a record/i);
});

test('a different year is orange and names the year', () => {
  const verdict = buildVerdict(
    { title: 'framing student engagement in higher education', year: 2011 },
    [candidate({ score: 1 })],
  );
  assert.equal(verdict.level, 'orange');
  assert.match(verdict.spoken, /2011/);
  assert.match(verdict.spoken, /2013/);
});

test('a different DOI is orange', () => {
  const verdict = buildVerdict(
    { title: 'framing student engagement in higher education', doi: '10.9999/wrong' },
    [candidate({ score: 1 })],
  );
  assert.equal(verdict.level, 'orange');
  assert.match(verdict.spoken, /DOI/);
});

test('no candidate is red', () => {
  const verdict = buildVerdict({ title: 'a paper that does not exist' }, []);
  assert.equal(verdict.level, 'red');
  assert.match(verdict.spoken, /No record matches/i);
});

test('a weak candidate is red, not orange', () => {
  const verdict = buildVerdict(
    { title: 'quantum gravity in the kitchen' },
    [candidate({ title: 'Framing student engagement in higher education', score: 0.2 })],
  );
  assert.equal(verdict.level, 'red');
});

test('similarity ranks a near title above an unrelated one', () => {
  const near = titleSimilarity(
    'kahu framing student engagement',
    'Framing student engagement in higher education',
    ['Ella R. Kahu'],
  );
  const far = titleSimilarity(
    'kahu framing student engagement',
    'Deep learning for protein folding',
  );
  assert.ok(near > far);
  assert.ok(near > 0.8);
});

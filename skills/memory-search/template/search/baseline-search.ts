import { bm25Score } from './bm25';
import { normalizeText } from './normalize';
import { byScoreThenId, DEFAULT_K, SearchDoc, SearchHit, SearchIndexOptions, SearchQuery, SearchResult } from './search-index';
import { charLength, queryTerms } from './tokenizer';

/**
 * 테스트용 비교 검색. 운영 코드에서는 쓰지 않는다.
 *
 * 역인덱스·순위표 없이 "모든 문서를 하나씩 보고, 들어 있으면 담고, 전부 정렬"한다.
 * 느리지만 틀리기 어렵다. SearchIndex와 같은 결과가 나오는지 비교해서 색인이 맞는지 확인한다.
 * 한 글자 검색어도 부분 문자열로 찾으므로, SearchIndex의 singleChar가 "substring"일 때만 결과가 완전히 같다.
 */
export function baselineSearch<M>(
  docs: ReadonlyArray<SearchDoc<M>>,
  options: SearchIndexOptions,
  query: SearchQuery<M> = {},
): SearchResult<M> {
  const fields = options.fields;
  const rows = docs.map((d) => {
    const texts = fields.map((f) => normalizeText(d.fields[f.name] ?? ''));
    return { d, texts, lens: texts.map(charLength) };
  });
  const terms = queryTerms(query.q);
  const n = rows.length;
  const avgLens = fields.map((_, i) => (n === 0 ? 0 : rows.reduce((a, r) => a + r.lens[i], 0) / n));
  const contains = (texts: string[], t: string) => texts.some((x) => x.includes(t));
  const df = new Map(terms.map((t) => [t, rows.filter((r) => contains(r.texts, t)).length]));

  const hits: SearchHit<M>[] = [];
  for (const r of rows) {
    if (!terms.every((t) => contains(r.texts, t))) continue;
    if (query.filter && !query.filter(r.d.meta, r.d.id)) continue;
    const score = terms.length === 0 ? 0 : bm25Score(r, terms, df, n, avgLens, fields, options.bm25);
    hits.push({ id: r.d.id, score, meta: r.d.meta });
  }
  hits.sort(query.sort ?? byScoreThenId);
  return { total: hits.length, items: hits.slice(0, query.k ?? DEFAULT_K) };
}

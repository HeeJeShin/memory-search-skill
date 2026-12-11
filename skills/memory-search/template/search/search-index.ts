import { bm25Score, Bm25Params, DEFAULT_BM25, FieldSpec } from './bm25';
import { DocId, intersect, InvertedIndex } from './inverted-index';
import { normalizeText } from './normalize';
import { bigrams, charLength, queryTerms } from './tokenizer';
import { TopK } from './top-k';

export type { DocId } from './inverted-index';
export type { FieldSpec, Bm25Params } from './bm25';

/** 색인에 넣는 문서. 검색할 텍스트(fields)와, 필터·화면에 쓸 값(meta)을 나눠 둔다 */
export interface SearchDoc<M> {
  id: DocId;
  /**
   * 수정할 때마다 커지는 숫자(선택). 있으면 더 큰 version만 반영해서,
   * 늦게 도착한 옛날 내용이 새 내용을 덮어쓰지 않게 한다.
   */
  version?: number;
  /** 필드 이름 → 원본 텍스트. 정규화는 색인이 한다 */
  fields: Record<string, string | null | undefined>;
  meta: M;
}

export interface SearchIndexOptions {
  /** 검색할 필드와 가중치. 순서가 점수 계산 순서다 */
  fields: FieldSpec[];
  bm25?: Bm25Params;
  /**
   * 한 글자 검색어를 어떻게 찾을지.
   * - "word"(기본): 정확히 그 한 글자인 단어만 찾는다. 빠르지만 "티"로 "티셔츠"를 못 찾는다.
   * - "substring": 모든 문서를 훑어 부분 문자열로 찾는다. 정확하지만 문서 수에 비례해 느리다.
   *   문서가 수만 개 이하라면 이쪽이 편하다.
   */
  singleChar?: 'word' | 'substring';
}

export interface SearchHit<M> {
  id: DocId;
  score: number;
  meta: M;
}

export interface SearchQuery<M> {
  q?: string;
  /** meta로 거르는 조건. 예: (m) => m.year === 2020 */
  filter?: (meta: M, id: DocId) => boolean;
  /** 결과 개수. 기본 10 */
  k?: number;
  /** 정렬. 기본은 점수 높은 순 → id 작은 순(항상 같은 순서가 나오게) */
  sort?: (a: SearchHit<M>, b: SearchHit<M>) => number;
}

export interface SearchResult<M> {
  /** 조건을 만족한 문서 수(k로 자르기 전) */
  total: number;
  items: SearchHit<M>[];
}

export const DEFAULT_K = 10;

interface Stored<M> {
  id: DocId;
  version?: number;
  meta: M;
  texts: string[];
  lens: number[];
}

/**
 * 메모리 검색 색인. 원본은 DB에 두고, 검색용 데이터만 메모리에 만든다.
 *
 * 모든 메서드가 동기 코드다(await 없음). Node.js는 한 번에 한 가지 일만 하므로,
 * 검색 도중에 upsert가 끼어들지 못하고 검색은 바뀌기 전 또는 후의 상태만 본다.
 */
export class SearchIndex<M> {
  private readonly docs = new Map<DocId, Stored<M>>();
  private readonly index = new InvertedIndex();
  private readonly totalLens: number[];
  private readonly fields: FieldSpec[];
  private readonly bm25: Bm25Params;
  private readonly singleChar: 'word' | 'substring';

  constructor(options: SearchIndexOptions) {
    if (options.fields.length === 0) throw new Error('fields가 비어 있습니다');
    this.fields = options.fields.map((f) => ({ ...f }));
    this.bm25 = options.bm25 ?? DEFAULT_BM25;
    this.singleChar = options.singleChar ?? 'word';
    this.totalLens = this.fields.map(() => 0);
  }

  /** 문서 목록으로 새 색인을 만든다. 서버가 켜질 때 쓴다 */
  static build<M>(options: SearchIndexOptions, docs: Iterable<SearchDoc<M>>): SearchIndex<M> {
    const s = new SearchIndex<M>(options);
    for (const d of docs) s.upsert(d);
    return s;
  }

  get size(): number {
    return this.docs.size;
  }

  has(id: DocId): boolean {
    return this.docs.has(id);
  }

  /** 이 문서의 version. 없으면 undefined */
  versionOf(id: DocId): number | undefined {
    return this.docs.get(id)?.version;
  }

  /**
   * 넣거나 바꾼다. 둘 다 version이 있고 새 version이 크지 않으면 무시하고 false.
   * 수정 API에서 DB 저장이 끝난 뒤 그 문서만 다시 읽어 부른다.
   */
  upsert(doc: SearchDoc<M>): boolean {
    const old = this.docs.get(doc.id);
    if (old && old.version !== undefined && doc.version !== undefined && old.version >= doc.version) return false;
    if (old) this.detach(old);
    const texts = this.fields.map((f) => normalizeText(doc.fields[f.name] ?? ''));
    const stored: Stored<M> = { id: doc.id, version: doc.version, meta: doc.meta, texts, lens: texts.map(charLength) };
    this.docs.set(doc.id, stored);
    this.index.add(doc.id, texts);
    stored.lens.forEach((l, i) => (this.totalLens[i] += l));
    return true;
  }

  /** 뺀다(삭제·비공개). 없으면 false */
  remove(id: DocId): boolean {
    const old = this.docs.get(id);
    if (!old) return false;
    this.detach(old);
    this.docs.delete(id);
    return true;
  }

  search(query: SearchQuery<M> = {}): SearchResult<M> {
    const k = query.k ?? DEFAULT_K;
    if (!Number.isInteger(k) || k < 1) throw new RangeError(`k는 1 이상의 정수여야 합니다: ${k}`);
    const sort = query.sort ?? byScoreThenId;
    const terms = queryTerms(query.q);
    const df = new Map<string, number>();

    let candidates: Iterable<DocId>;
    if (terms.length === 0) {
      candidates = this.docs.keys();
    } else {
      const sets = terms.map((t) => {
        const m = this.matchSet(t);
        df.set(t, m.size); // df는 필터와 상관없이 전체 문서 기준
        return m;
      });
      candidates = intersect(sets);
    }

    const n = this.docs.size;
    const avgLens = this.totalLens.map((t) => (n === 0 ? 0 : t / n));
    const top = new TopK<SearchHit<M>>(k, sort);
    for (const id of candidates) {
      const d = this.docs.get(id)!;
      if (query.filter && !query.filter(d.meta, id)) continue;
      const score = terms.length === 0 ? 0 : bm25Score(d, terms, df, n, avgLens, this.fields, this.bm25);
      top.add({ id, score, meta: d.meta });
    }
    return { total: top.total, items: top.result() };
  }

  /** 메모리 사용량을 볼 때 쓰는 항목 수 */
  sizes() {
    return { docs: this.docs.size, ...this.index.sizes() };
  }

  /** 검색 단어가 어느 필드에든 부분 문자열로 들어 있는 문서 */
  private matchSet(term: string): Set<DocId> {
    const grams = [...new Set(bigrams(term))];
    if (grams.length === 0) {
      if (this.singleChar === 'word') return new Set(this.index.word(term) ?? []);
      const out = new Set<DocId>();
      for (const d of this.docs.values()) if (d.texts.some((t) => t.includes(term))) out.add(d.id);
      return out;
    }
    const postings = [];
    for (const g of grams) {
      const p = this.index.gram(g);
      if (!p) return new Set();
      postings.push(p);
    }
    // 두 글자 조각이 다 있어도 순서가 다를 수 있어서("셔츠티"), 실제로 들어 있는지 다시 본다
    const out = new Set<DocId>();
    for (const id of intersect(postings)) {
      if (this.docs.get(id)!.texts.some((t) => t.includes(term))) out.add(id);
    }
    return out;
  }

  private detach(d: Stored<M>): void {
    this.index.remove(d.id, d.texts);
    d.lens.forEach((l, i) => (this.totalLens[i] -= l));
  }
}

/** 점수 높은 순, 같으면 id 작은 순 */
export function byScoreThenId<M>(a: SearchHit<M>, b: SearchHit<M>): number {
  return b.score - a.score || compareIds(a.id, b.id);
}

export function compareIds(a: DocId, b: DocId): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

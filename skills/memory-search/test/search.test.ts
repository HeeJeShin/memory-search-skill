import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { baselineSearch } from '../template/search/baseline-search';
import { normalizeText } from '../template/search/normalize';
import { SearchDoc, SearchIndex, SearchIndexOptions, SearchQuery } from '../template/search/search-index';
import { bigrams, countOccurrences, queryTerms } from '../template/search/tokenizer';
import { TopK } from '../template/search/top-k';

type Meta = { year: number };
const FIELDS: SearchIndexOptions = { fields: [{ name: 'name', weight: 3 }, { name: 'desc', weight: 1 }] };
const doc = (id: number, name: string, desc = '', year = 2020, version?: number): SearchDoc<Meta> => ({
  id, version, fields: { name, desc }, meta: { year },
});
const ids = (r: { items: { id: unknown }[] }) => r.items.map((x) => x.id);

describe('정규화와 자르기', () => {
  it('기호·이모지·전각·대문자를 정리한다', () => {
    assert.equal(normalizeText('★반팔-티셔츠 ＴＥＥ!'), '반팔 티셔츠 tee');
    assert.equal(normalizeText('👕티셔츠 ①번'), '티셔츠 1번');
    assert.equal(normalizeText('café'), 'café');
    assert.equal(normalizeText(' ...★ '), '');
  });

  it('두 글자씩 자르고, 한 글자는 []', () => {
    assert.deepEqual(bigrams('티셔츠'), ['티셔', '셔츠']);
    assert.deepEqual(bigrams('𠀀𠀁가'), ['𠀀𠀁', '𠀁가']);
    assert.deepEqual(bigrams('a'), []);
  });

  it('검색어는 중복 없이 정렬된다', () => {
    assert.deepEqual(queryTerms('티셔츠 검정 티셔츠 TEE tee'), ['tee', '검정', '티셔츠']);
    assert.deepEqual(queryTerms('  '), []);
    assert.deepEqual(queryTerms(undefined), []);
  });

  it('출현 횟수는 겹치지 않게 센다', () => {
    assert.equal(countOccurrences('aaaa', 'aa'), 2);
    assert.equal(countOccurrences('티셔츠 셔츠', '셔츠'), 2);
  });
});

describe('SearchIndex', () => {
  const idx = SearchIndex.build(FIELDS, [
    doc(1, '데일리 티셔츠', '면 100% 반팔'),
    doc(2, '오버핏 셔츠', '옥스포드'),
    doc(3, '후드티', '티셔츠와 잘 어울려요'),
    doc(4, '검정 바지', '', 2018),
  ]);

  it('부분 문자열로 찾는다: "셔츠"로 티셔츠도 나온다', () => {
    assert.deepEqual(new Set(ids(idx.search({ q: '셔츠' }))), new Set([1, 2, 3]));
  });

  it('이름에 있는 문서가 설명에만 있는 문서보다 위', () => {
    const r = idx.search({ q: '티셔츠' });
    assert.deepEqual(ids(r), [1, 3]);
    assert.ok(r.items[0].score > r.items[1].score);
  });

  it('여러 단어는 모두 들어 있어야 한다(AND)', () => {
    assert.deepEqual(ids(idx.search({ q: '데일리 셔츠' })), [1]);
    assert.deepEqual(ids(idx.search({ q: '데일리 바지' })), []);
  });

  it('두 글자 조각이 다 있어도 이어져 있지 않으면 걸러 낸다', () => {
    // "셔츠티" = "셔츠" + "츠티". 둘 다 있지만 "셔츠티"는 없다
    const g = SearchIndex.build(FIELDS, [doc(1, '셔츠 츠티커'), doc(2, '반팔셔츠티')]);
    assert.deepEqual(ids(g.search({ q: '셔츠티' })), [2]);
  });

  it('검색어가 없으면 전체, 점수 0, id 순', () => {
    const r = idx.search({});
    assert.equal(r.total, 4);
    assert.deepEqual(ids(r), [1, 2, 3, 4]);
  });

  it('filter와 k, total', () => {
    assert.deepEqual(ids(idx.search({ filter: (m) => m.year === 2018 })), [4]);
    const r = idx.search({ q: '셔츠', k: 1 });
    assert.equal(r.total, 3);
    assert.equal(r.items.length, 1);
    assert.throws(() => idx.search({ k: 0 }), RangeError);
  });

  it('한 글자: word는 단어 일치만, substring은 부분 문자열', () => {
    const w = SearchIndex.build(FIELDS, [doc(1, '티셔츠'), doc(2, '티 셔츠')]);
    assert.deepEqual(ids(w.search({ q: '티' })), [2]);
    const s = SearchIndex.build({ ...FIELDS, singleChar: 'substring' }, [doc(1, '티셔츠'), doc(2, '티 셔츠')]);
    assert.deepEqual(new Set(ids(s.search({ q: '티' }))), new Set([1, 2]));
  });

  it('version: 더 큰 것만 반영, 옛날 내용은 무시', () => {
    const v = SearchIndex.build(FIELDS, [doc(1, '셔츠', '', 2020, 2)]);
    assert.equal(v.upsert(doc(1, '바지', '', 2020, 1)), false);
    assert.deepEqual(ids(v.search({ q: '셔츠' })), [1]);
    assert.equal(v.upsert(doc(1, '바지', '', 2020, 3)), true);
    assert.deepEqual(ids(v.search({ q: '셔츠' })), []);
    assert.deepEqual(ids(v.search({ q: '바지' })), [1]);
  });

  it('remove 뒤에는 안 나오고, 문자열 id도 된다', () => {
    const r = SearchIndex.build<null>(FIELDS, [{ id: 'a', fields: { name: '텀블러' }, meta: null }]);
    assert.equal(r.remove('a'), true);
    assert.equal(r.remove('a'), false);
    assert.equal(r.search({ q: '텀블러' }).total, 0);
  });
});

describe('TopK', () => {
  it('전체 정렬의 앞 K개와 같다', () => {
    const xs = Array.from({ length: 200 }, (_, i) => (i * 37) % 101);
    const t = new TopK<number>(10, (a, b) => a - b);
    xs.forEach((x) => t.add(x));
    assert.deepEqual(t.result(), [...xs].sort((a, b) => a - b).slice(0, 10));
    assert.equal(t.total, 200);
  });
});

/** 무작위 데이터로 색인 검색과 단순 검색을 비교한다. 같은 시드면 같은 데이터 */
describe('단순 검색과 비교', () => {
  const WORDS = ['데일리', '티셔츠', '반팔티', '셔츠', '오버핏', '후드티', '투싼', '아반떼', '쏘나타', 'SSD', 'USB-C',
    'Eco', 'tumbler', '면100%', '검정', '★신상★', '가', '티', '미션', '떨림', '엔진오일', '누유'];
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  }
  const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const text = (r: () => number, min: number, max: number) =>
    Array.from({ length: min + Math.floor(r() * (max - min + 1)) }, () => pick(r, WORDS))
      .reduce((acc, w) => acc + (r() < 0.25 ? '' : ' ') + w, '')
      .trim();
  const randomDoc = (r: () => number, id: number, version: number): SearchDoc<Meta> =>
    doc(id, text(r, 1, 3), text(r, 0, 8), 2010 + Math.floor(r() * 10), version);
  function randomQuery(r: () => number): SearchQuery<Meta> {
    const q: SearchQuery<Meta> = {};
    const terms = Array.from({ length: Math.floor(r() * 4) }, () => {
      const cs = Array.from(normalizeText(pick(r, WORDS)).split(' ')[0] || '가');
      if (cs.length < 2 || r() < 0.15) return pick(r, cs);
      const s = Math.floor(r() * (cs.length - 1));
      return cs.slice(s, s + 2 + Math.floor(r() * (cs.length - s - 1))).join('');
    });
    if (terms.length) q.q = terms.join(' ');
    if (r() < 0.3) { const y = 2010 + Math.floor(r() * 10); q.filter = (m) => m.year >= y; }
    if (r() < 0.5) q.k = 1 + Math.floor(r() * 30);
    return q;
  }

  it('색인으로 만든 결과와 전체를 훑은 결과가 같다(300개 문서, 검색 1,000번)', () => {
    const options: SearchIndexOptions = { ...FIELDS, singleChar: 'substring' };
    const r = rng(42);
    const docs = Array.from({ length: 300 }, (_, i) => randomDoc(r, i + 1, 1));
    const idx = SearchIndex.build(options, docs);
    for (let i = 0; i < 1000; i++) {
      const q = randomQuery(r);
      assert.deepEqual(idx.search(q), baselineSearch(docs, options, q), `검색 ${i}: ${q.q ?? '(없음)'}`);
    }
  });

  it('수정·삭제를 섞은 뒤에도 처음부터 만든 색인과 같다', () => {
    const options: SearchIndexOptions = { ...FIELDS, singleChar: 'substring' };
    const r = rng(7);
    const live = new Map<number, SearchDoc<Meta>>();
    const idx = new SearchIndex<Meta>(options);
    for (let step = 0; step < 2000; step++) {
      const id = 1 + Math.floor(r() * 150);
      if (r() < 0.2) { idx.remove(id); live.delete(id); continue; }
      const d = randomDoc(r, id, step);
      idx.upsert(d);
      live.set(id, d);
    }
    const docs = [...live.values()];
    for (let i = 0; i < 300; i++) {
      const q = randomQuery(r);
      assert.deepEqual(idx.search(q), baselineSearch(docs, options, q));
    }
  });

  it('singleChar가 word여도 두 글자 이상 검색은 같다', () => {
    const r = rng(3);
    const docs = Array.from({ length: 200 }, (_, i) => randomDoc(r, i + 1, 1));
    const idx = SearchIndex.build(FIELDS, docs);
    let compared = 0;
    for (let i = 0; i < 500; i++) {
      const q = randomQuery(r);
      if (queryTerms(q.q).some((t) => Array.from(t).length < 2)) continue;
      assert.deepEqual(idx.search(q), baselineSearch(docs, FIELDS, q));
      compared++;
    }
    assert.ok(compared > 200);
  });
});

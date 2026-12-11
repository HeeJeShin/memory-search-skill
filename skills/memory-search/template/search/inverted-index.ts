import { bigrams, words } from './tokenizer';

export type DocId = string | number;

/**
 * 역인덱스: 단어 → 문서 id, 두 글자 조각(2-gram) → 문서 id.
 * 책 뒤의 찾아보기처럼 "이 조각이 어느 문서에 있는지"를 미리 적어 둔다.
 * 후보를 줄이는 데만 쓰고, 최종 판정은 실제 부분 문자열 확인으로 한다.
 */
export class InvertedIndex {
  private readonly wordPostings = new Map<string, Set<DocId>>();
  private readonly gramPostings = new Map<string, Set<DocId>>();

  add(id: DocId, normalizedTexts: readonly string[]): void {
    const t = tokens(normalizedTexts);
    for (const w of t.words) addPosting(this.wordPostings, w, id);
    for (const g of t.grams) addPosting(this.gramPostings, g, id);
  }

  /** add 때와 같은 텍스트를 넘겨야 한다 */
  remove(id: DocId, normalizedTexts: readonly string[]): void {
    const t = tokens(normalizedTexts);
    for (const w of t.words) removePosting(this.wordPostings, w, id);
    for (const g of t.grams) removePosting(this.gramPostings, g, id);
  }

  word(w: string): ReadonlySet<DocId> | undefined {
    return this.wordPostings.get(w);
  }

  gram(g: string): ReadonlySet<DocId> | undefined {
    return this.gramPostings.get(g);
  }

  /** 메모리 사용량을 볼 때 쓰는 항목 수 */
  sizes(): { wordKeys: number; gramKeys: number; postings: number } {
    let postings = 0;
    for (const s of this.wordPostings.values()) postings += s.size;
    for (const s of this.gramPostings.values()) postings += s.size;
    return { wordKeys: this.wordPostings.size, gramKeys: this.gramPostings.size, postings };
  }
}

function tokens(normalizedTexts: readonly string[]): { words: Set<string>; grams: Set<string> } {
  const ws = new Set<string>();
  const gs = new Set<string>();
  for (const text of normalizedTexts) {
    for (const w of words(text)) {
      ws.add(w);
      for (const g of bigrams(w)) gs.add(g);
    }
  }
  return { words: ws, grams: gs };
}

function addPosting(map: Map<string, Set<DocId>>, key: string, id: DocId): void {
  let s = map.get(key);
  if (!s) map.set(key, (s = new Set()));
  s.add(id);
}

function removePosting(map: Map<string, Set<DocId>>, key: string, id: DocId): void {
  const s = map.get(key);
  if (!s) return;
  s.delete(id);
  if (s.size === 0) map.delete(key);
}

/** 교집합. 가장 작은 집합부터 돌아서 빠르다 */
export function intersect(sets: ReadonlyArray<ReadonlySet<DocId>>): Set<DocId> {
  if (sets.length === 0) return new Set();
  const sorted = [...sets].sort((a, b) => a.size - b.size);
  const out = new Set<DocId>();
  outer: for (const id of sorted[0]) {
    for (let i = 1; i < sorted.length; i++) if (!sorted[i].has(id)) continue outer;
    out.add(id);
  }
  return out;
}

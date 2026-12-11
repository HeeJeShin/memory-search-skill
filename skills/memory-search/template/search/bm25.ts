import { countOccurrences } from './tokenizer';

/** 검색할 필드와 가중치. 예: 이름 3.0, 설명 1.0 → 이름에 있으면 더 위로 */
export interface FieldSpec {
  name: string;
  weight: number;
}

export interface Bm25Params {
  /** 같은 단어가 여러 번 나올 때 점수가 얼마나 빨리 포화되는지. 보통 1.2 */
  k1: number;
  /** 긴 필드를 얼마나 손해 보게 할지(0~1). 보통 0.75 */
  b: number;
}

export const DEFAULT_BM25: Bm25Params = { k1: 1.2, b: 0.75 };

/** 점수 계산에 필요한 문서 정보: 필드별 정규화 텍스트와 길이(FieldSpec 순서) */
export interface ScoredText {
  texts: readonly string[];
  lens: readonly number[];
}

/**
 * 필드별 가중치를 둔 BM25(BM25F의 단순형).
 *   idf(t)    = ln(1 + (N - df + 0.5) / (df + 0.5))           드문 단어일수록 크다
 *   norm(f)   = 1 - b + b * len(f) / avglen(f)                 긴 필드일수록 크다
 *   tf'(t)    = Σ_f weight_f * tf(t, f) / norm(f)
 *   score     = Σ_t idf(t) * tf' * (k1 + 1) / (tf' + k1)
 * tf는 "부분 문자열로 몇 번 나오나"다. terms는 정렬해서 넘긴다(합산 순서 고정).
 */
export function bm25Score(
  doc: ScoredText,
  terms: readonly string[],
  df: ReadonlyMap<string, number>,
  n: number,
  avgLens: readonly number[],
  fields: readonly FieldSpec[],
  p: Bm25Params = DEFAULT_BM25,
): number {
  const norms = fields.map((_, i) => 1 - p.b + p.b * ratio(doc.lens[i], avgLens[i]));
  let s = 0;
  for (const t of terms) {
    let tfp = 0;
    for (let i = 0; i < fields.length; i++) tfp += (fields[i].weight * countOccurrences(doc.texts[i], t)) / norms[i];
    if (tfp === 0) continue;
    s += (idf(n, df.get(t) ?? 0) * tfp * (p.k1 + 1)) / (tfp + p.k1);
  }
  return s;
}

export function idf(n: number, df: number): number {
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

function ratio(len: number, avg: number): number {
  return avg === 0 ? 0 : len / avg;
}

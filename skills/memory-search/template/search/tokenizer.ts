import { normalizeText } from './normalize';

/** 정규화한 텍스트를 공백 단위 단어로 나눈다. 빈 문자열이면 [] */
export function words(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(' ');
}

/**
 * 단어를 두 글자씩 겹쳐 자른다(2-gram). 글자는 코드 포인트 단위라 이모지·한자 확장 문자도 한 글자로 센다.
 * 예: "티셔츠" → ["티셔", "셔츠"]. 한 글자 단어는 [].
 */
export function bigrams(word: string): string[] {
  const cs = Array.from(word);
  const out: string[] = [];
  for (let i = 0; i + 1 < cs.length; i++) out.push(cs[i] + cs[i + 1]);
  return out;
}

/**
 * 검색어 → 검색 단어 목록. 중복을 없애고 정렬한다.
 * 정렬하는 이유: 점수를 더하는 순서가 항상 같아야, 같은 검색이 같은 부동소수점 점수를 낸다.
 */
export function queryTerms(q: string | undefined): string[] {
  if (q === undefined) return [];
  return [...new Set(words(normalizeText(q)))].sort();
}

/** 코드 포인트 길이 */
export function charLength(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

/** 겹치지 않게 센 출현 횟수. 예: ("aaaa", "aa") → 2 */
export function countOccurrences(text: string, term: string): number {
  if (term.length === 0) return 0;
  let count = 0;
  for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + term.length)) count++;
  return count;
}

/**
 * 검색 텍스트 정규화. 색인할 때와 검색할 때 반드시 같은 함수를 쓴다.
 *
 * 1. NFKC: 전각 문자(ＴＥＥ), 원 문자(①) 같은 호환 문자를 보통 문자로 바꾼다.
 * 2. 소문자로 바꾼다.
 * 3. 글자(\p{L})와 숫자(\p{N})가 아닌 것(기호, 이모지, 구두점)은 공백으로 바꾼다.
 * 4. 연속 공백을 한 칸으로 줄이고 앞뒤 공백을 없앤다.
 *
 * 예: "★반팔-티셔츠 ＴＥＥ!" → "반팔 티셔츠 tee"
 */
export function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

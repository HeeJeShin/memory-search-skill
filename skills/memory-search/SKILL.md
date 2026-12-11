---
name: memory-search
description: 검색 엔진·DB 전문 검색·검색 라이브러리 없이, TypeScript 프로젝트에 메모리 검색(두 글자 역인덱스 + 필드 가중 BM25 + 상위 K)을 넣는다. 원본은 DB에 두고 서버가 켜질 때 검색용 데이터를 만들며, 수정되면 그 문서만 바꾼다. "검색 넣어줘", "검색 기능 만들어줘", "부분 문자열 검색", "관련도 순 검색", "/memory-search" 등에 사용.
---

# 메모리 검색 넣기

검색 계산 코드는 `template/search/`에 있고, 프레임워크와 DB를 모릅니다. 이 스킬은 그 코드를 대상 프로젝트에 **복사**하고, 프로젝트의 데이터와 연결하는 코드만 새로 씁니다.

## 이 스킬의 파일
이 SKILL.md가 있는 폴더를 `<SKILL>`이라고 부릅니다.
- `<SKILL>/template/search/`: 프로젝트에 그대로 복사할 검색 코드
  - `search-index.ts`: `SearchIndex` (넣기·바꾸기·빼기·검색)
  - `baseline-search.ts`: 테스트용 단순 검색. 운영 코드에서는 쓰지 않는다
  - 나머지: 정규화, 두 글자 자르기, 역인덱스, BM25, 상위 K
- `<SKILL>/test/search.test.ts`: 검색 코드 자체의 테스트. 프로젝트 테스트를 쓸 때 사례를 가져다 쓴다
- `<SKILL>/references/nestjs-prisma.md`: NestJS + Prisma에 연결하는 예시

## 언제 맞고, 언제 안 맞나

먼저 확인하고, 안 맞으면 넣기 전에 사용자에게 말합니다.

| 맞음 | 안 맞음 |
|---|---|
| 문서가 수천~10만 개 | 수십만 개 이상 (메모리가 부족해진다. 상품 이름·설명 10만 개에서 색인만 약 300MB였다. 문서 길이에 따라 다르다) |
| 서버가 한 대 | 서버가 여러 대 (서버마다 색인이 따로라, 수정을 서로 알리는 장치가 필요) |
| "셔츠"로 "티셔츠"를 찾는 부분 문자열 검색 | 오타 교정, 비슷한 말, 형태소 분석이 필요함 |
| 검색 엔진을 따로 운영하기 부담스러움 | 이미 Elasticsearch 같은 검색 서버가 있음 |

문서가 수백 개뿐이면 DB의 `contains`(ILIKE)로도 충분히 빠릅니다. 그때는 **관련도 순서**나 **여러 필드 가중치**가 필요한지 물어보고 진행합니다.

## 순서

1. **대상 확인**
   - TypeScript인지, 어느 프레임워크인지(NestJS, Express, Next.js Route Handler 등), 테스트 도구(Jest, Vitest)가 무엇인지 봅니다.
   - 무엇을 검색할지 정합니다: **검색할 텍스트 필드와 가중치**(예: 이름 3, 설명 1), **거를 조건**(meta에 넣을 값), **정렬**(기본은 점수 → id).
   - 이미 검색 기능이 있으면, 바꿀지 옆에 새로 둘지 사용자에게 묻습니다. 기존 API 응답 모양은 유지합니다.

2. **코드 복사**
   ```bash
   cp -R <SKILL>/template/search <프로젝트의 src>/search-core
   ```
   - 폴더 이름은 프로젝트 관례를 따릅니다. 복사한 파일은 고치지 않는 것이 원칙입니다. 고쳐야 하면 이유를 사용자에게 말합니다.
   - ESM 프로젝트(`"type": "module"`, import에 `.js` 확장자 필요)면 상대 import에 `.js`를 붙입니다.

3. **문서 만들기(어댑터)**: DB 행 → `SearchDoc` 변환 함수 하나를 씁니다.
   ```ts
   function toSearchDoc(row: CarModel): SearchDoc<CarMeta> {
     return {
       id: row.id,
       version: row.version,              // 없으면 생략. 있으면 늦게 온 옛날 내용을 무시한다
       fields: { name: row.name, desc: row.description },
       meta: { year: row.year, maker: row.maker },  // 거르기·화면에 쓸 값만
     };
   }
   ```
   - 보이면 안 되는 문서(삭제, 비공개, 판매 중지)는 **색인에 넣지 않거나 `remove`** 합니다. filter로 거르면 점수 통계(N)에 섞입니다.

4. **연결**: `references/nestjs-prisma.md`의 세 가지를 프로젝트에 맞게 씁니다.
   - **켜질 때 전체 만들기**: DB에서 **나눠 읽기**(마지막 id 다음부터 N개씩). 한 번에 다 읽으면 큰 데이터에서 메모리가 터집니다.
   - **준비 전에는 503**: 다 만들기 전에 검색하면 빈 결과처럼 보이므로 "준비 중"이라고 답합니다.
   - **수정하면 그 문서만**: DB 저장이 끝난 뒤 그 문서를 다시 읽어 `upsert`/`remove`.

5. **테스트**: 프로젝트의 테스트 도구로 씁니다.
   - 실제 데이터 모양으로 몇 건: 부분 문자열("셔츠" → "티셔츠"), 이름 가중치, filter, 빈 검색어, k.
   - **비교 테스트**: 같은 문서로 `SearchIndex.build(...)`와 `baselineSearch(...)` 결과가 같은지(`singleChar: 'substring'`일 때 완전히 같다).
   - 수정 API를 부른 뒤 바로 검색에 반영되는지(통합 테스트가 있으면).

6. **확인과 보고**: 타입 검사, 테스트, 가능하면 실제 서버에서 검색 한 번. 사용자에게 아래를 알려 줍니다.
   - 무엇을 어떤 가중치로 검색하는지, 한 글자 검색을 어떻게 처리하는지
   - 한계: 메모리 사용량, 서버가 여러 대가 되면 필요한 것, 오타·동의어 미지원

## SearchIndex 사용법

```ts
import { SearchIndex } from './search-core';

const index = SearchIndex.build<CarMeta>(
  { fields: [{ name: 'name', weight: 3 }, { name: 'desc', weight: 1 }], singleChar: 'substring' },
  rows.map(toSearchDoc),
);

index.upsert(toSearchDoc(updated));  // version이 더 클 때만 반영, 반영했으면 true
index.remove(id);

const { total, items } = index.search({
  q: '미션 떨림',
  filter: (m) => m.year >= 2018,
  k: 10,
  // sort: (a, b) => a.meta.price - b.meta.price || b.score - a.score,  // 다른 정렬이 필요하면
});
// items: [{ id, score, meta }]
```

## 검색 규칙 (사용자가 물으면 이대로 설명)

- **정규화**: 대소문자, 전각, 기호·이모지를 정리합니다. `"★반팔-티셔츠"` → `"반팔 티셔츠"`
- **일치**: 검색어를 공백으로 나눈 **모든 단어**가 어느 필드에든 **부분 문자열**로 있어야 합니다(AND).
- **두 글자 역인덱스**: 단어를 두 글자씩 잘라(`티셔츠` → `티셔`, `셔츠`) 후보를 빨리 줄이고, 실제로 들어 있는지 다시 확인합니다.
- **한 글자**: 기본 `'word'`는 그 글자 하나인 단어만, `'substring'`은 전체를 훑어 부분 문자열로 찾습니다.
- **점수**: 필드 가중 BM25. 가중치가 큰 필드에 있을수록, 드문 단어일수록, 필드가 짧을수록 높습니다.
- **정렬**: 기본은 점수 높은 순, 같으면 id 작은 순. 같은 검색은 항상 같은 순서입니다.
- **동시성**: 모든 메서드가 동기 코드라, 검색 도중에 수정이 끼어들지 않습니다.

## 하지 말 것

- 이 스킬 폴더의 `template/`을 대상 프로젝트에 맞춰 고치지 않습니다(복사본을 고칩니다).
- 사용자가 요청하지 않은 기존 검색 API 응답 형식 변경, DB 스키마 변경은 하지 않습니다. `version` 칸이 필요해 보이면 먼저 묻습니다.
- 메모리 측정 없이 "빠르다", "충분하다"고 단정하지 않습니다. 잰 값이 없으면 추정이라고 말합니다.

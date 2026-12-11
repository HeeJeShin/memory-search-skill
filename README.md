# memory-search-skill

검색 엔진·DB 전문 검색·검색 라이브러리 없이, **TypeScript 프로젝트에 검색을 넣어 주는 [Claude Code](https://claude.com/claude-code) 스킬**입니다.

"셔츠"로 "티셔츠"를 찾는 부분 문자열 검색과, 이름에 있는 결과를 위로 올리는 관련도 순서가 필요한데 Elasticsearch를 따로 운영하기는 부담스러울 때 씁니다. 원본은 DB에 두고, 검색용 데이터만 서버 메모리에 만듭니다.

## 하는 일

| 단계 | 내용 |
|---|---|
| 확인 | 프로젝트의 프레임워크·테스트 도구, 문서 수, 서버 대수를 보고 이 방식이 맞는지 먼저 말함 |
| 복사 | 프레임워크를 모르는 검색 코드(`template/search`)를 프로젝트에 복사 |
| 연결 | DB 행 → 검색 문서 변환, 켜질 때 나눠 읽어 전체 만들기, 수정되면 그 문서만 바꾸기 |
| 테스트 | 실제 데이터 모양의 사례 + **단순 검색과 결과가 같은지** 비교 |

## 검색 방식

| 항목 | 내용 |
|---|---|
| 정규화 | 대소문자, 전각, 기호·이모지 정리. `"★반팔-티셔츠"` → `"반팔 티셔츠"` |
| 일치 | 모든 검색 단어가 어느 필드에든 부분 문자열로 있어야 함(AND) |
| 색인 | 두 글자 역인덱스로 후보를 줄이고, 실제로 들어 있는지 다시 확인 |
| 점수 | 필드별 가중치를 둔 BM25. 예: 이름 3, 설명 1 |
| 상위 K | 전부 정렬하지 않고 K칸 순위표만 유지(이진 탐색으로 자리 찾기) |
| 수정 반영 | 그 문서만 교체. `version`이 있으면 늦게 온 옛날 내용은 무시 |
| 동시성 | 모든 메서드가 동기 코드라 검색 도중에 수정이 끼어들지 않음 |

```ts
const index = SearchIndex.build<CarMeta>(
  { fields: [{ name: 'name', weight: 3 }, { name: 'desc', weight: 1 }] },
  rows.map(toSearchDoc),
);
index.search({ q: '미션 떨림', filter: (m) => m.year >= 2018, k: 10 });
// → { total, items: [{ id, score, meta }] }
```

## 설치

Node.js 18 이상이 필요합니다.

```bash
git clone https://github.com/HeeJeShin/memory-search-skill.git
cd memory-search-skill/skills/memory-search
npm install   # 스킬 자체의 테스트를 돌릴 때만 필요

# Claude Code 개인 스킬 폴더에 연결
mkdir -p ~/.claude/skills
ln -s "$PWD" ~/.claude/skills/memory-search
```

## 사용

Claude Code에서:

```
차종 이름이랑 설명으로 검색되게 해 줘. 이름에 있으면 더 위로
```

또는 `/memory-search`

예제 실행: `cd skills/memory-search && npx tsx ../../examples/demo.ts`

## 테스트

```bash
cd skills/memory-search
npm test
```

정규화, 두 글자 자르기, version, 삭제 같은 사례와 함께 **무작위 문서 300개로 검색 1,000번**을 돌려, 색인 검색과 "전체를 하나씩 보는 단순 검색"의 결과가 같은지 비교합니다. 수정·삭제를 2,000번 섞은 뒤에도 같은지 봅니다.

## 맞지 않는 경우

- 문서가 수십만 개 이상: 메모리가 부족해집니다. 상품 이름·설명 10만 개에서 색인만 약 300MB였습니다.
- 서버가 여러 대: 서버마다 색인이 따로라 수정을 서로 알려야 합니다(Redis Pub/Sub 등).
- 오타 교정, 동의어, 형태소 분석이 필요할 때.
- 한 글자 검색은 기본값에서 "그 한 글자인 단어"만 찾습니다. `singleChar: 'substring'`으로 바꾸면 전체를 훑어 찾습니다.

## 구조

```
skills/memory-search/
├── SKILL.md                    # Claude가 읽는 작업 순서와 규칙
├── references/nestjs-prisma.md # NestJS + Prisma 연결 예시
├── template/search/            # 프로젝트에 복사하는 검색 코드
│   ├── search-index.ts         # SearchIndex: 넣기·바꾸기·빼기·검색
│   ├── baseline-search.ts      # 테스트용 단순 검색
│   ├── inverted-index.ts, bm25.ts, top-k.ts, tokenizer.ts, normalize.ts
└── test/search.test.ts
examples/demo.ts
```

## 만든 이유

검색 라이브러리를 쓰지 않고 검색을 직접 만들어 본 적이 있습니다. 두 글자 역인덱스, BM25, 상위 K 고르기, 수정 반영까지 만들고 나니, 다른 프로젝트에서도 같은 고민을 반복하지 않도록 데이터 모양에 묶이지 않게 다시 정리했습니다.

## License

MIT

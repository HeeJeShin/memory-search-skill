# NestJS + Prisma에 연결하기

예시는 "차종(CarModel)을 이름과 설명으로 검색"입니다. 모델 이름과 필드는 프로젝트에 맞게 바꿉니다.

## 1. 검색 서비스

```ts
import { Injectable, Logger, OnApplicationBootstrap, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SearchDoc, SearchIndex, SearchIndexOptions } from '../search-core';

type CarMeta = { name: string; year: number };

const OPTIONS: SearchIndexOptions = {
  fields: [{ name: 'name', weight: 3 }, { name: 'desc', weight: 1 }],
  singleChar: 'substring', // 문서가 적으면 한 글자도 부분 문자열로
};
const BATCH = 5000;

@Injectable()
export class CarSearchService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CarSearchService.name);
  private index: SearchIndex<CarMeta> | null = null; // null = 아직 준비 중

  constructor(private readonly prisma: PrismaService) {}

  /** 서버가 켜질 때 전체를 만든다. 다 만든 뒤 한 번에 바꿔 끼운다 */
  async onApplicationBootstrap() {
    const started = Date.now();
    const next = new SearchIndex<CarMeta>(OPTIONS);
    let lastId = 0;
    for (;;) {
      // 한꺼번에 읽지 않고, 마지막 id 다음부터 BATCH개씩 끝까지 읽는다
      const rows = await this.prisma.carModel.findMany({
        where: { id: { gt: lastId }, isPublished: true },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (rows.length === 0) break;
      for (const r of rows) next.upsert(toSearchDoc(r));
      lastId = rows[rows.length - 1].id;
    }
    this.index = next;
    this.logger.log(`검색 색인 준비: ${next.size}개, ${Date.now() - started}ms`);
  }

  get ready(): boolean {
    return this.index !== null;
  }

  search(q: string | undefined, year?: number, k = 10) {
    if (!this.index) throw new ServiceUnavailableException('검색 준비 중입니다');
    return this.index.search({ q, k, filter: year === undefined ? undefined : (m) => m.year === year });
  }

  /** 등록·수정·삭제 API에서 DB 저장이 끝난 뒤 부른다 */
  async refresh(id: number) {
    if (!this.index) return; // 준비 중이면 전체 만들기가 최신 내용을 읽는다
    const row = await this.prisma.carModel.findUnique({ where: { id } });
    if (!row || !row.isPublished) this.index.remove(id);
    else this.index.upsert(toSearchDoc(row));
  }
}

function toSearchDoc(r: { id: number; name: string; description: string | null; year: number }): SearchDoc<CarMeta> {
  return { id: r.id, fields: { name: r.name, desc: r.description }, meta: { name: r.name, year: r.year } };
}
```

## 2. 수정 API에서 부르기

```ts
async update(id: number, dto: UpdateCarDto) {
  const saved = await this.prisma.carModel.update({ where: { id }, data: dto });
  await this.carSearch.refresh(id); // 저장이 끝난 뒤
  return saved;
}
```

- **저장이 성공한 뒤**에 부릅니다. 트랜잭션 안에서 부르면, 롤백된 내용이 검색에 들어갈 수 있습니다.
- 두 수정이 거의 동시에 오면 `refresh`가 늦게 읽은 쪽이 남습니다. 각자 DB를 **다시 읽기** 때문에 결국 최신 값이 됩니다.
- 더 엄격하게 하려면 테이블에 `version` 칸(수정마다 +1)을 두고 `SearchDoc.version`에 넣습니다. 그러면 늦게 온 옛날 내용은 `upsert`가 무시합니다. 스키마를 바꾸는 일이라 먼저 사용자에게 묻습니다.

## 3. 준비 상태 확인

헬스 체크가 있으면 `ready`를 연결합니다. 배포 플랫폼이 준비된 서버에만 요청을 보내게 하면, 사용자는 "준비 중"을 보지 않습니다.

```ts
@Get('health/ready')
ready() {
  if (!this.carSearch.ready) throw new ServiceUnavailableException();
  return { ok: true };
}
```

## 서버가 여러 대가 되면

서버마다 색인이 따로 있어서, 한 서버에서 수정하면 다른 서버는 모릅니다(옛날 내용이 보일 수 있음).
- Redis Pub/Sub 같은 것으로 "이 id가 바뀌었다"를 알리고, 받은 서버가 `refresh(id)`를 부릅니다.
- 메시지를 놓칠 수 있으니, 주기적으로 `updatedAt`이나 `version`을 비교해 놓친 것을 다시 읽습니다.
- 문서가 아주 많아지면 검색 서버(Elasticsearch, OpenSearch 등)를 따로 두는 쪽이 낫습니다.

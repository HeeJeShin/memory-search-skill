// 실행: cd skills/memory-search && npx tsx ../../examples/demo.ts
import { SearchIndex } from '../skills/memory-search/template/search';

type Meta = { year: number };
const index = SearchIndex.build<Meta>(
  { fields: [{ name: 'name', weight: 3 }, { name: 'desc', weight: 1 }], singleChar: 'substring' },
  [
    { id: 1, fields: { name: '투싼 NX4', desc: '미션 떨림, 엔진오일 누유 점검' }, meta: { year: 2021 } },
    { id: 2, fields: { name: '아반떼 CN7', desc: '저속 미션 울컥임' }, meta: { year: 2020 } },
    { id: 3, fields: { name: '쏘나타 DN8', desc: '엔진 소음' }, meta: { year: 2019 } },
  ],
);

for (const q of ['미션', '투싼', '엔진 누유', '싼']) {
  const r = index.search({ q });
  console.log(`"${q}" → ${r.total}개:`, r.items.map((h) => `${h.id}(${h.score.toFixed(3)})`).join(', '));
}
console.log('2020년 이후 "미션" →', index.search({ q: '미션', filter: (m) => m.year >= 2020 }).items.map((h) => h.id));

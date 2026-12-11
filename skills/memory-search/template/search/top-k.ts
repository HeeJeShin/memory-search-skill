/**
 * 상위 K개만 들고 있는 정렬된 배열. 전부 정렬하지 않고 K칸 순위표만 유지한다.
 * 새 항목은 이진 탐색으로 자리를 찾아 끼우고, K개가 넘으면 맨 뒤를 뺀다.
 * K가 작을 때(100 이하) 힙보다 단순하고 충분히 빠르다. 최악 O(n·K).
 */
export class TopK<T> {
  private readonly items: T[] = [];
  private seen = 0;

  constructor(
    private readonly k: number,
    private readonly compare: (a: T, b: T) => number,
  ) {}

  add(x: T): void {
    this.seen++;
    const a = this.items;
    if (a.length === this.k && this.compare(x, a[a.length - 1]) >= 0) return;
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.compare(a[mid], x) <= 0) lo = mid + 1;
      else hi = mid;
    }
    a.splice(lo, 0, x);
    if (a.length > this.k) a.pop();
  }

  /** 지금까지 들어온 개수(K로 자르기 전) */
  get total(): number {
    return this.seen;
  }

  result(): T[] {
    return [...this.items];
  }
}

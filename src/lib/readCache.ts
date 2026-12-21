// Map iteration order tracks least recently used entries. Pending reads are
// shared separately so eviction never starts a duplicate network request.
export class ReadCache<T> {
  private values = new Map<string, { value: T; expires: number; weight: number }>();
  private pending = new Map<string, Promise<T>>();
  private total = 0;
  private options: { ttl: number; capacity: number; weight: (value: T) => number };

  constructor(options: ReadCache<T>["options"]) {
    this.options = options;
  }

  lookup(key: string): Promise<T> | undefined {
    const entry = this.values.get(key);
    if (entry) {
      this.values.delete(key);
      if (entry.expires > Date.now()) {
        this.values.set(key, entry);
        return Promise.resolve(entry.value);
      }
      this.total -= entry.weight;
    }
    return this.pending.get(key);
  }

  read(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.lookup(key);
    if (hit) return hit;

    const request = load().then(value => {
      // A refresh or logout can supersede an unfinished request.
      if (this.pending.get(key) !== request) return value;
      const weight = this.options.weight(value);
      if (weight > 0 && weight <= this.options.capacity) {
        this.values.set(key, { value, weight, expires: Date.now() + this.options.ttl });
        this.total += weight;
        for (const [oldKey, entry] of this.values) {
          if (this.total <= this.options.capacity) break;
          this.values.delete(oldKey);
          this.total -= entry.weight;
        }
      }
      return value;
    }).finally(() => {
      if (this.pending.get(key) === request) this.pending.delete(key);
    });
    this.pending.set(key, request);
    return request;
  }

  invalidate(matches: (key: string) => boolean = () => true) {
    for (const [key, entry] of this.values) {
      if (matches(key)) {
        this.values.delete(key);
        this.total -= entry.weight;
      }
    }
    for (const key of this.pending.keys()) {
      if (matches(key)) this.pending.delete(key);
    }
  }
}

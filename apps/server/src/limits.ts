/** Token bucket sederhana. */
export class Bucket {
  private tokens: number;
  constructor(private capacity: number, private perSec: number, private last = Date.now()) { this.tokens = capacity; }
  take(now = Date.now()) {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
  idle(now: number, ms: number) { return now - this.last > ms; }
}
/** Bucket per kunci (mis. IP), dibersihkan berkala agar memori tidak tumbuh terus. */
export class KeyedLimit {
  private map = new Map<string, Bucket>();
  constructor(private capacity: number, private perSec: number) {}
  take(key: string) {
    let b = this.map.get(key);
    if (!b) this.map.set(key, (b = new Bucket(this.capacity, this.perSec)));
    return b.take();
  }
  sweep(now = Date.now()) { for (const [k, b] of this.map) if (b.idle(now, 600_000)) this.map.delete(k); }
}

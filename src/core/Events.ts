/** Tiny event bus: systems announce things (vehicle entered, item picked up, zombie killed)
 *  and the story listens, without the systems knowing about the story. */
type Fn = (...args: any[]) => void;

export class Events {
  private map = new Map<string, Set<Fn>>();
  on(ev: string, fn: Fn) { (this.map.get(ev) ?? this.map.set(ev, new Set()).get(ev)!).add(fn); return () => this.off(ev, fn); }
  off(ev: string, fn: Fn) { this.map.get(ev)?.delete(fn); }
  emit(ev: string, ...args: unknown[]) { for (const f of this.map.get(ev) ?? []) f(...args); }
}

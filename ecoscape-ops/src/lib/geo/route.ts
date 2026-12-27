import { milesBetween, type Point } from "./distance";

// One stop on a route: a visit, and where it is (null if the address isn't located).
export type Stop<T> = { id: string; point: Point | null; item: T };

// How much shorter a different order has to be before it's used instead of plain
// "nearest stop first" (about 90 yards), so stops aren't shuffled around for nothing.
const WORTH_IT_MILES = 0.05;
// Up to this many stops, every order is weighed up; beyond it, a good order is improved
// until nothing helps, which is quick and very close to the best.
const EXACT_STOPS = 11;

// The length of the round trip: from the start, through the stops in this order, and back.
export function roundTripMiles(start: Point, points: Point[]): number {
  if (points.length === 0) return 0;
  let miles = milesBetween(start, points[0]);
  for (let i = 1; i < points.length; i++) miles += milesBetween(points[i - 1], points[i]);
  return miles + milesBetween(points[points.length - 1], start);
}

// Nearest stop first from the start, then the nearest to that, and so on.
function nearestFirst(start: Point, points: Point[]): number[] {
  const order: number[] = [];
  const left = points.map((_, i) => i);
  let here = start;
  while (left.length > 0) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (milesBetween(here, points[left[i]]) < milesBetween(here, points[left[best]])) best = i;
    }
    const [next] = left.splice(best, 1);
    order.push(next);
    here = points[next];
  }
  return order;
}

// The shortest round trip through every point (Held–Karp: the best way to have done each set
// of stops, ending at each one).
function shortestExact(start: Point, points: Point[]): number[] {
  const n = points.length;
  const home = points.map((p) => milesBetween(start, p));
  const between = points.map((a) => points.map((b) => milesBetween(a, b)));
  const size = 1 << n;
  const miles = new Float64Array(size * n).fill(Infinity);
  const before = new Int8Array(size * n).fill(-1);
  for (let i = 0; i < n; i++) miles[(1 << i) * n + i] = home[i];
  for (let done = 1; done < size; done++) {
    for (let last = 0; last < n; last++) {
      const soFar = miles[done * n + last];
      if (soFar === Infinity) continue;
      for (let next = 0; next < n; next++) {
        if (done & (1 << next)) continue;
        const at = (done | (1 << next)) * n + next;
        if (soFar + between[last][next] < miles[at]) {
          miles[at] = soFar + between[last][next];
          before[at] = last;
        }
      }
    }
  }
  let done = size - 1;
  let last = 0;
  for (let i = 1; i < n; i++) if (miles[done * n + i] + home[i] < miles[done * n + last] + home[last]) last = i;
  const order: number[] = [];
  while (last >= 0) {
    order.unshift(last);
    const previous = before[done * n + last];
    done ^= 1 << last;
    last = previous;
  }
  return order;
}

// Improves an order by turning stretches of it around, as long as that makes the trip shorter.
function improved(start: Point, points: Point[], from: number[]): number[] {
  const order = [...from];
  const at = (i: number) => (i < 0 || i >= order.length ? start : points[order[i]]);
  let better = true;
  for (let round = 0; better && round < 60; round++) {
    better = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const now = milesBetween(at(i - 1), at(i)) + milesBetween(at(j), at(j + 1));
        const turned = milesBetween(at(i - 1), at(j)) + milesBetween(at(i), at(j + 1));
        if (turned < now - 1e-9) {
          order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
          better = true;
        }
      }
    }
  }
  return order;
}

// The suggested order: the shortest round trip from the start, through every stop, and back
// (straight-line distance). A round trip is as long either way round, so it begins at the end
// nearer the start. Stops with no location go last, in the order given.
export function suggestedOrder<T>(start: Point | null, stops: Stop<T>[]): Stop<T>[] {
  const located = stops.filter((s) => s.point);
  const unlocated = stops.filter((s) => !s.point);
  if (!start) return [...located, ...unlocated];

  const points = located.map((s) => s.point!);
  const simple = nearestFirst(start, points);
  let order = simple;
  if (points.length > 2) {
    const short = points.length <= EXACT_STOPS ? shortestExact(start, points) : improved(start, points, simple);
    const length = (o: number[]) => roundTripMiles(start, o.map((i) => points[i]));
    if (length(short) < length(simple) - WORTH_IT_MILES) {
      const backwards = milesBetween(start, points[short[short.length - 1]]) < milesBetween(start, points[short[0]]);
      order = backwards ? [...short].reverse() : short;
    }
  }
  return [...order.map((i) => located[i]), ...unlocated];
}

// The order to show: the one set with the arrows if there is one (visits added to the
// route since then go after it, in the suggested order from its last stop), otherwise the
// suggested order.
export function routeOrder<T>(start: Point | null, stops: Stop<T>[], manual: string[] | null): Stop<T>[] {
  if (!manual) return suggestedOrder(start, stops);
  const byId = new Map(stops.map((s) => [s.id, s]));
  const kept = manual.map((id) => byId.get(id)).filter((s): s is Stop<T> => s !== undefined);
  const keptIds = new Set(kept.map((s) => s.id));
  const lastPoint = kept.findLast((s) => s.point)?.point ?? start;
  return [...kept, ...suggestedOrder(lastPoint, stops.filter((s) => !keptIds.has(s.id)))];
}

// The order after moving one stop up or down a place (unchanged at either end).
export function moveStop(order: string[], id: string, direction: "up" | "down"): string[] {
  const i = order.indexOf(id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

import { addDays, weekdayOf } from "@/lib/dates";
import { milesBetween, type Point } from "@/lib/geo/distance";
import { roundTripMiles, suggestedOrder } from "@/lib/geo/route";
import type { Frequency } from "@/lib/schedule/constants";

// "Plan my week": small changes that make the regular weeks shorter. Two kinds:
//   day   put someone on a day when you're already near them, so there's less driving
//   week  start some every-other-week people a week later, so one week isn't full and the
//         next one light
// Each idea is one visit to move, with their later visits following it. Nothing here changes
// anything: the owner says yes to each one.

// Someone with a repeat service.
export type RegularVisit = {
  customerId: string;
  name: string;
  frequency: Frequency;
  // A date on their regular cadence: which weekday they're on, and which week.
  regularDate: string;
  // Their next visit still to be done: the one that would move.
  jobId: string;
  nextDate: string;
  point: Point;
};

export type PlanIdea = {
  kind: "day" | "week";
  jobId: string;
  name: string;
  from: string;
  to: string;
  // Straight-line miles saved each time (day ideas only).
  milesSaved: number;
};

// Not worth asking someone to change days for less than this.
const WORTH_MILES = 0.5;
// A day isn't filled past this, unless your busiest day already is.
const FULL_DAY = 8;
const MAX_DAY_IDEAS = 5;

const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));
const dayInWeekOf = (date: string, weekday: number) => addDays(mondayOf(date), (weekday + 6) % 7);
const weekNumber = (date: string) => Math.round(Date.parse(`${mondayOf(date)}T00:00:00Z`) / (7 * 86_400_000));
const isOdd = (date: string) => Math.abs(weekNumber(date)) % 2;

const inOrder = (shop: Point, visits: RegularVisit[]) =>
  suggestedOrder(shop, visits.map((v) => ({ id: v.jobId, point: v.point, item: v }))).map((s) => s.item);
const loop = (shop: Point, visits: RegularVisit[]) => roundTripMiles(shop, inOrder(shop, visits).map((v) => v.point));

// What dropping one stop from a round trip saves, and what adding one costs at the best place.
function savedWithout(shop: Point, route: RegularVisit[], v: RegularVisit): number {
  const i = route.indexOf(v);
  const before = route[i - 1]?.point ?? shop;
  const after = route[i + 1]?.point ?? shop;
  return milesBetween(before, v.point) + milesBetween(v.point, after) - milesBetween(before, after);
}
function costToAdd(shop: Point, route: RegularVisit[], v: RegularVisit): number {
  const points = [shop, ...route.map((r) => r.point), shop];
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    best = Math.min(best, milesBetween(points[i - 1], v.point) + milesBetween(v.point, points[i]) - milesBetween(points[i - 1], points[i]));
  }
  return best;
}

export function planIdeas(shop: Point, visits: RegularVisit[], today: string): PlanIdea[] {
  const ideas: PlanIdea[] = [];
  const weekday = new Map(visits.map((v) => [v.jobId, weekdayOf(v.regularDate)]));
  const on = (day: number) => visits.filter((v) => weekday.get(v.jobId) === day);
  const moved = new Set<string>();

  // Better days, the biggest saving first, each one taking the ones before it into account.
  while (ideas.length < MAX_DAY_IDEAS) {
    const days = [...new Set(weekday.values())].filter((d) => d !== 0);
    const routes = new Map(days.map((d) => [d, inOrder(shop, on(d))]));
    const limit = Math.max(FULL_DAY, ...days.map((d) => on(d).length));
    let best: { v: RegularVisit; day: number; miles: number } | null = null;
    for (const v of visits) {
      if (moved.has(v.jobId)) continue;
      const now = weekday.get(v.jobId)!;
      const route = routes.get(now);
      if (!route) continue;
      const saved = savedWithout(shop, route, v);
      for (const day of days) {
        if (day === now || on(day).length >= limit) continue;
        const miles = saved - costToAdd(shop, routes.get(day)!, v);
        if (miles >= WORTH_MILES && miles > (best?.miles ?? 0)) best = { v, day, miles };
      }
    }
    if (!best) break;
    const { v, day, miles } = best;
    let to = dayInWeekOf(v.nextDate, day);
    if (to < today) to = addDays(to, 7);
    // (Already there, for this visit only: it still has to become their regular day.)
    if (to === v.nextDate) to = addDays(to, 7);
    ideas.push({ kind: "day", jobId: v.jobId, name: v.name, from: v.nextDate, to, milesSaved: miles });
    weekday.set(v.jobId, day);
    moved.add(v.jobId);
  }

  // Even out the every-other-week people on each day.
  for (const day of [1, 2, 3, 4, 5, 6]) {
    const regulars = on(day);
    const other = regulars.filter((v) => v.frequency === "biweekly");
    const odd = other.filter((v) => isOdd(v.regularDate) === 1);
    const even = other.filter((v) => isOdd(v.regularDate) === 0);
    const [more, fewer] = odd.length > even.length ? [odd, even] : [even, odd];
    const count = Math.floor((more.length - fewer.length) / 2);
    const canMove = more.filter((v) => !moved.has(v.jobId));
    if (count < 1 || canMove.length < count) continue;
    const every = regulars.filter((v) => v.frequency === "weekly");
    let best: { pick: RegularVisit[]; miles: number } | null = null;
    for (const pick of choices(canMove, count).slice(0, 40)) {
      const miles = loop(shop, [...every, ...more.filter((v) => !pick.includes(v))]) + loop(shop, [...every, ...fewer, ...pick]);
      if (!best || miles < best.miles - 1e-9) best = { pick, miles };
    }
    for (const v of best?.pick ?? []) {
      ideas.push({ kind: "week", jobId: v.jobId, name: v.name, from: v.nextDate, to: addDays(dayInWeekOf(v.nextDate, day), 7), milesSaved: 0 });
    }
  }
  return ideas;
}

// Every way to pick `count` of these.
function choices<T>(from: T[], count: number): T[][] {
  if (count === 0) return [[]];
  return from.flatMap((first, i) => choices(from.slice(i + 1), count - 1).map((rest) => [first, ...rest]));
}

// Straight-line miles to roughly what you'd drive.
export const roughDrivingMiles = (straight: number) => Math.max(1, Math.round(straight * 1.6));

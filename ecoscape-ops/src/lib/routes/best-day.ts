import { addDays, nextWeekdayOnOrAfter, weekdayOf } from "@/lib/dates";
import { milesBetween, type Point } from "@/lib/geo/distance";

// The best day to book an address: the weekday you're already closest to it. Booking people
// onto a day you're nearby anyway is what keeps a mowing route quick, so this is shown
// wherever a first visit is picked.

// Someone with a repeat service: the weekday they're on (0 = Sunday … 6 = Saturday), and where.
export type RegularStop = { customerId: string; weekday: number; point: Point };

export type DayFit = {
  weekday: number;
  // How many regular stops that day has already.
  stops: number;
  // How far the closest of them is (straight line).
  nearestMiles: number;
};

// How many days to offer.
export const DAYS_OFFERED = 3;

// The weekdays with regular stops, best first for this address. A customer's own visits
// don't count: the question is how good the day is without them.
export function bestDays(here: Point, regulars: RegularStop[], customerId?: string): DayFit[] {
  const days = new Map<number, { customers: Set<string>; nearestMiles: number }>();
  for (const r of regulars) {
    if (r.customerId === customerId) continue;
    const day = days.get(r.weekday) ?? { customers: new Set<string>(), nearestMiles: Infinity };
    // Someone with two services on the same day is still one stop.
    day.customers.add(r.customerId);
    day.nearestMiles = Math.min(day.nearestMiles, milesBetween(here, r.point));
    days.set(r.weekday, day);
  }
  // To a tenth of a mile, as shown: if two days are as close, the one with fewer stops.
  const tenths = (d: DayFit) => Math.round(d.nearestMiles * 10);
  return [...days]
    .map(([weekday, d]) => ({ weekday, stops: d.customers.size, nearestMiles: d.nearestMiles }))
    .sort((a, b) => tenths(a) - tenths(b) || a.stops - b.stops || a.weekday - b.weekday)
    .slice(0, DAYS_OFFERED);
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayLabel = (weekday: number) => WEEKDAYS[weekday];

// "8 regular stops, closest 0.3 mi away"
export function fitLabel(fit: DayFit): string {
  const away = fit.nearestMiles < 0.1 ? "less than 0.1 mi" : `${fit.nearestMiles < 10 ? fit.nearestMiles.toFixed(1) : Math.round(fit.nearestMiles)} mi`;
  return fit.stops === 1 ? `1 regular stop, ${away} away` : `${fit.stops} regular stops, closest ${away} away`;
}

// The date to use when a day is picked: that weekday in the week already chosen for the first
// visit (so picking Thursday while booking for April stays in April), and never before today.
export function dateForDay(weekday: number, startDate: string, today: string): string {
  const monday = startDate ? addDays(startDate, -((weekdayOf(startDate) + 6) % 7)) : today;
  return nextWeekdayOnOrAfter(monday > today ? monday : today, weekday);
}

// What the best-day lookup answers for an address being typed in (see schedule/best-day).
export type BestDayAnswer = { fits: DayFit[]; problem?: string };

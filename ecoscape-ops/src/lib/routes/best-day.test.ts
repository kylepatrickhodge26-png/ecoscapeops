import { describe, expect, it } from "vitest";

import { bestDays, dateForDay, fitLabel, weekdayLabel, type RegularStop } from "./best-day";

// Two route days along one road: Mondays around -73.10, Thursdays around -73.00 (5 miles east).
const MON = 1;
const THU = 4;
const at = (lon: number) => ({ lat: 40.84, lon });
const stop = (customerId: string, weekday: number, lon: number): RegularStop => ({ customerId, weekday, point: at(lon) });
const REGULARS = [stop("a", MON, -73.1), stop("b", MON, -73.11), stop("c", MON, -73.12), stop("d", THU, -73.0), stop("e", THU, -73.01)];

const days = (fits: { weekday: number }[]) => fits.map((f) => weekdayLabel(f.weekday));

describe("bestDays", () => {
  it("puts the day with the closest regular stop first", () => {
    expect(days(bestDays(at(-73.105), REGULARS))).toEqual(["Monday", "Thursday"]);
    expect(days(bestDays(at(-73.005), REGULARS))).toEqual(["Thursday", "Monday"]);
  });

  it("says how many stops each day has, and how far the closest is", () => {
    const [best, next] = bestDays(at(-73.105), REGULARS);
    expect(best).toMatchObject({ weekday: MON, stops: 3 });
    expect(best.nearestMiles).toBeCloseTo(0.26, 2);
    expect(next).toMatchObject({ weekday: THU, stops: 2 });
  });

  it("prefers the day with fewer stops when two are as close", () => {
    // Halfway between a Monday stop and a Thursday stop.
    expect(days(bestDays(at(-73.055), REGULARS))).toEqual(["Thursday", "Monday"]);
  });

  it("leaves the customer's own visits out", () => {
    const [best] = bestDays(at(-73.1), REGULARS, "a");
    expect(best).toMatchObject({ weekday: MON, stops: 2 });
    expect(best.nearestMiles).toBeGreaterThan(0.4);
    // A day that's only their own isn't a day at all.
    expect(bestDays(at(-73.1), [stop("a", MON, -73.1)], "a")).toEqual([]);
  });

  it("counts someone with two services on a day once", () => {
    expect(bestDays(at(-73.1), [stop("a", MON, -73.1), stop("a", MON, -73.1), stop("b", MON, -73.11)])[0].stops).toBe(2);
  });

  it("offers at most three days, and none without regular stops", () => {
    const everyDay = [1, 2, 3, 4, 5].map((weekday, i) => stop(`c${i}`, weekday, -73 - i / 100));
    expect(days(bestDays(at(-73), everyDay))).toEqual(["Monday", "Tuesday", "Wednesday"]);
    expect(bestDays(at(-73), [])).toEqual([]);
  });
});

describe("fitLabel", () => {
  it.each([
    [{ weekday: THU, stops: 8, nearestMiles: 0.31 }, "8 regular stops, closest 0.3 mi away"],
    [{ weekday: THU, stops: 1, nearestMiles: 0.31 }, "1 regular stop, 0.3 mi away"],
    [{ weekday: THU, stops: 8, nearestMiles: 0.02 }, "8 regular stops, closest less than 0.1 mi away"],
    [{ weekday: THU, stops: 2, nearestMiles: 14.6 }, "2 regular stops, closest 15 mi away"],
  ])("%o", (fit, label) => {
    expect(fitLabel(fit)).toBe(label);
  });
});

describe("dateForDay", () => {
  const TODAY = "2026-12-26"; // a Saturday
  it("is the next one from today when nothing later was picked", () => {
    expect(dateForDay(THU, TODAY, TODAY)).toBe("2026-12-31");
    expect(dateForDay(MON, "", TODAY)).toBe("2026-12-28");
    expect(dateForDay(6, TODAY, TODAY)).toBe(TODAY);
  });
  it("stays in the week already picked", () => {
    expect(dateForDay(THU, "2027-04-05", TODAY)).toBe("2027-04-08");
    expect(dateForDay(MON, "2027-04-08", TODAY)).toBe("2027-04-05");
  });
  it("never goes before today", () => {
    expect(dateForDay(MON, "2026-12-27", TODAY)).toBe("2026-12-28");
  });
});

import { describe, expect, it } from "vitest";

import { planIdeas, type RegularVisit } from "./plan-week";

const shop = { lat: 40.8, lon: -73.1 };
// About `n` miles north / east of the shop.
const at = (north: number, east = 0) => ({ lat: 40.8 + north / 69, lon: -73.1 + east / 52.3 });
const MON = "2027-04-05";
const THU = "2027-04-08";
const visit = (name: string, date: string, point: { lat: number; lon: number }, frequency: RegularVisit["frequency"] = "weekly"): RegularVisit => ({
  customerId: name, name, frequency, regularDate: date, jobId: name, nextDate: date, point,
});

describe("planIdeas", () => {
  it("leaves a good week alone", () => {
    const week = [visit("a", MON, at(2)), visit("b", MON, at(2.1)), visit("c", THU, at(-2)), visit("d", THU, at(-2.1))];
    expect(planIdeas(shop, week, "2027-01-01")).toEqual([]);
  });
  it("puts someone on the day you're already near them, in the same week", () => {
    const week = [visit("a", MON, at(2)), visit("b", MON, at(2.1)), visit("c", THU, at(-2)), visit("far", THU, at(2.2))];
    const [idea, ...rest] = planIdeas(shop, week, "2027-01-01");
    expect(rest).toEqual([]);
    expect(idea).toMatchObject({ kind: "day", name: "far", from: THU, to: MON });
    expect(idea.milesSaved).toBeGreaterThan(3);
  });
  it("never picks a day that's already gone by", () => {
    const week = [visit("a", MON, at(2)), visit("b", MON, at(2.1)), visit("c", THU, at(-2)), visit("far", THU, at(2.2))];
    expect(planIdeas(shop, week, "2027-04-07")[0].to).toBe("2027-04-12");
  });
  it("doesn't overfill a day", () => {
    const full = Array.from({ length: 8 }, (_, i) => visit(`m${i}`, MON, at(2 + i / 50)));
    const week = [...full, visit("c", THU, at(-2)), visit("far", THU, at(2.2))];
    expect(planIdeas(shop, week, "2027-01-01")).toEqual([]);
  });
  it("splits every-other-week people between the two weeks", () => {
    const names = ["a", "b", "c", "d"];
    const week = names.map((n, i) => visit(n, MON, at(1 + i / 10), "biweekly"));
    const ideas = planIdeas(shop, week, "2027-01-01");
    expect(ideas).toHaveLength(2);
    for (const idea of ideas) expect(idea).toMatchObject({ kind: "week", from: MON, to: "2027-04-12" });
    // Once they've moved, there's nothing left to do.
    const after = week.map((v) => (ideas.some((i) => i.jobId === v.jobId) ? { ...v, regularDate: "2027-04-12", nextDate: "2027-04-12" } : v));
    expect(planIdeas(shop, after, "2027-01-01")).toEqual([]);
  });
  it("has nothing to say about no one", () => {
    expect(planIdeas(shop, [], "2027-01-01")).toEqual([]);
  });
});

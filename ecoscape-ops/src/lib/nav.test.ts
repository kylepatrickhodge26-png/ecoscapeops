import { describe, expect, it } from "vitest";

import { activeSection, crewSections, isCurrent, ownerSections } from "./nav";

const owner = ownerSections({ newRequests: 2, hasCrew: true });

describe("menu sections", () => {
  it("puts the route first for owners, then the plan and customers", () => {
    expect(owner.map((s) => s.label)).toEqual(["Route", "Plan", "Customers", "Money", "Menu"]);
  });
  it("keeps the right section highlighted on every page", () => {
    const cases: Record<string, string> = {
      "/dashboard": "home",
      "/customers/abc/edit": "customers",
      "/requests": "customers",
      "/plan": "schedule",
      "/schedule/jobs/1": "schedule",
      "/my-jobs": "schedule",
      "/weather/area": "more",
      "/quotes/new": "money",
      "/invoices/1": "money",
      "/expenses": "money",
      "/reports": "money",
      "/money": "money",
      "/crew": "more",
      "/time/1": "more",
      "/settings/checklists": "more",
      "/settings/faq": "more",
      "/help": "more",
    };
    for (const [path, key] of Object.entries(cases)) expect(activeSection(owner, path)?.key, path).toBe(key);
  });
  it("doesn't confuse similar paths", () => {
    expect(activeSection(owner, "/customers-export")).toBeUndefined();
    expect(isCurrent("/requests", "/request")).toBe(false);
  });
  it("shows My jobs only once there's a crew", () => {
    const solo = ownerSections({ newRequests: 0, hasCrew: false });
    expect(solo.find((s) => s.key === "schedule")!.links.map((l) => l.label)).toEqual(["My week", "Calendar"]);
  });
  it("carries the new-request count to the Customers tab", () => {
    expect(owner.find((s) => s.key === "customers")!.badge).toBe(2);
    expect(owner.find((s) => s.key === "customers")!.links.map((l) => l.label)).toContain("Requests");
  });
  it("leaves Requests out when there are none waiting", () => {
    expect(ownerSections({ newRequests: 0, hasCrew: false }).find((s) => s.key === "customers")!.links).toEqual([]);
  });
  it("gives crew only Today and My jobs, with no money pages", () => {
    const crew = crewSections();
    expect(crew.map((s) => s.label)).toEqual(["Today", "My jobs"]);
    expect(activeSection(crew, "/invoices")).toBeUndefined();
    expect(activeSection(crew, "/search")).toBeUndefined();
  });
});

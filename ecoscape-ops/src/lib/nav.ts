// The app's menu: the day's route first, then planning the week, then customers. Each section
// owns the pages under it, so the right tab stays highlighted wherever you are, and its pages
// show as a short row of links at the top.

export type SubLink = { href: string; label: string; badge?: number };
export type NavSection = {
  key: "home" | "customers" | "schedule" | "money" | "more" | "my-jobs";
  href: string;
  label: string;
  // Pages (path prefixes) that belong to this section.
  owns: string[];
  links: SubLink[];
  badge?: number;
};

const owns = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function ownerSections(opts: { newRequests: number; hasCrew: boolean }): NavSection[] {
  return [
    { key: "home", href: "/dashboard", label: "Route", owns: ["/dashboard"], links: [] },
    {
      key: "schedule",
      href: "/plan",
      label: "Plan",
      owns: ["/plan", "/schedule", "/my-jobs"],
      links: [
        { href: "/plan", label: "My week" },
        { href: "/schedule", label: "Calendar" },
        ...(opts.hasCrew ? [{ href: "/my-jobs", label: "My jobs" }] : []),
      ],
    },
    {
      key: "customers",
      href: "/customers",
      label: "Customers",
      owns: ["/customers", "/requests"],
      badge: opts.newRequests,
      // Requests from the website form show up only when there's one waiting.
      links:
        opts.newRequests > 0
          ? [
              { href: "/customers", label: "All customers" },
              { href: "/requests", label: "Requests", badge: opts.newRequests },
            ]
          : [],
    },
    // The rest isn't in the menu bar: it's behind Menu, with the parts not in use folded away.
    {
      key: "money",
      href: "/money",
      label: "Money",
      owns: ["/money", "/quotes", "/invoices", "/expenses", "/reports"],
      links: [
        { href: "/quotes", label: "Quotes" },
        { href: "/invoices", label: "Invoices" },
        { href: "/expenses", label: "Expenses" },
        { href: "/reports", label: "Reports" },
      ],
    },
    { key: "more", href: "/more", label: "Menu", owns: ["/more", "/weather", "/crew", "/settings", "/help", "/overview", "/time"], links: [] },
  ];
}

// Crew members only ever get their own jobs: Today (their route) and all their jobs.
export function crewSections(): NavSection[] {
  return [
    { key: "home", href: "/dashboard", label: "Today", owns: ["/dashboard"], links: [] },
    { key: "my-jobs", href: "/my-jobs", label: "My jobs", owns: ["/my-jobs"], links: [] },
  ];
}

export function activeSection(sections: NavSection[], pathname: string): NavSection | undefined {
  return sections.find((s) => s.owns.some((p) => owns(pathname, p)));
}

export function isCurrent(pathname: string, href: string): boolean {
  return owns(pathname, href);
}

import type { Metadata } from "next";

import { requireOwner } from "@/lib/auth";

import { signOut } from "../../(auth)/actions";
import { HubTiles } from "../hub-tiles";

export const metadata: Metadata = { title: "Menu" };

export default async function MorePage() {
  const { user } = await requireOwner();
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Menu</h1>
          <div className="meta">Signed in as {user.email}</div>
        </div>
      </div>
      <HubTiles
        tiles={[
          { href: "/weather", title: "Weather", text: "The rain forecast, and moving a rainy day's jobs." },
          { href: "/crew", title: "Crew", text: "Give the people who work with you their own login." },
          { href: "/settings", title: "Settings", text: "Your shop address, where every route starts, and work hours." },
          { href: "/help", title: "Help", text: "How to plan a week, move a job and more." },
        ]}
      />
      {/* Not in use, but nothing was thrown away: old records are still here. */}
      <details className="more-hidden">
        <summary>Hidden tools</summary>
        <HubTiles
          tiles={[
            { href: "/money", title: "Money", text: "Quotes, invoices, expenses and reports." },
            { href: "/overview", title: "Clock & numbers", text: "The time clock, and this month's totals." },
            { href: "/time", title: "Time", text: "Hours on each job." },
          ]}
        />
      </details>
      <form action={signOut} className="more-signout">
        <button type="submit" className="btn secondary">
          Sign out
        </button>
      </form>
    </>
  );
}

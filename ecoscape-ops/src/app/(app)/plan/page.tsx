import type { Metadata } from "next";
import Link from "next/link";

import { ActionButton } from "@/components/action-button";
import { Notice } from "@/components/notice";
import { requireOwner } from "@/lib/auth";
import { customerDisplayName } from "@/lib/customers/schema";
import { addDays, formatLongDate, formatShortDate, isISODate, todayInTimeZone, weekdayOf } from "@/lib/dates";
import { getShop } from "@/lib/geo/customers";
import { roundTripMiles, suggestedOrder } from "@/lib/geo/route";
import { planIdeas, roughDrivingMiles, type PlanIdea } from "@/lib/routes/plan-week";
import { getRegularVisits } from "@/lib/routes/regular-visits";
import { weekdayName } from "@/lib/schedule/move";
import { createClient } from "@/lib/supabase/server";

import { jobsBetween, type JobListItem } from "../schedule/queries";
import { acceptIdeas } from "./actions";

export const metadata: Metadata = { title: "Plan my week" };

const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

// The week at a glance, and what would make it shorter. Ideas only happen when tapped.
export default async function PlanPage(props: PageProps<"/plan">) {
  const { business } = await requireOwner();
  const params = await props.searchParams;
  const today = todayInTimeZone(business.time_zone);
  const [shop, first] = await Promise.all([getShop(business.id), firstDay(business.id, today)]);
  const week = mondayOf(isISODate(params.week) ? params.week : (first ?? today));
  const [jobs, groups] = await Promise.all([
    jobsBetween(business.id, week, addDays(week, 6)),
    shop ? getRegularVisits(business.id, today) : Promise.resolve([]),
  ]);
  const ideas = shop ? groups.flatMap((visits) => planIdeas(shop, visits, today)) : [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
    .map((date) => ({ date, jobs: inOrder(jobs.filter((j) => j.scheduled_date === date && j.status !== "cancelled"), shop) }))
    .filter((d) => d.jobs.length > 0);
  const moved = Number(params.moved) || 0;
  const left = Number(params.left) || 0;

  return (
    <div className="route-page">
      <div className="pagehead">
        <div>
          <h1>Plan my week</h1>
        </div>
      </div>
      {moved > 0 && (
        <Notice tone="success">
          Moved {moved} {moved === 1 ? "customer" : "customers"}, and their later visits with them. Let them know about the change.
        </Notice>
      )}
      {left > 0 && <Notice tone="error">{left} couldn&apos;t be moved. Try again below.</Notice>}

      <section className="plan-ideas" aria-label="Ideas">
        {!shop ? (
          <Notice tone="warn">
            <Link href="/settings">Set your shop address</Link> to get ideas for a shorter week.
          </Notice>
        ) : ideas.length === 0 ? (
          <div className="plan-good">
            <b>Your week looks good.</b> There&apos;s nothing worth moving.
          </div>
        ) : (
          <>
            <h2>
              {ideas.length} {ideas.length === 1 ? "idea" : "ideas"} for a better week
            </h2>
            <ul>
              {ideas.map((idea) => (
                <li key={idea.jobId} data-idea={idea.name}>
                  <div>
                    <b>{ideaTitle(idea)}</b>
                    <span className="subtext">{ideaWhy(idea)}</span>
                  </div>
                  <ActionButton action={acceptIdeas.bind(null, [{ jobId: idea.jobId, to: idea.to }])} label="Yes" pendingLabel="Moving…" />
                </li>
              ))}
            </ul>
            {ideas.length > 1 && (
              <ActionButton
                action={acceptIdeas.bind(null, ideas.map(({ jobId, to }) => ({ jobId, to })))}
                label={`Yes to all ${ideas.length}`}
                pendingLabel="Moving…"
                className="btn secondary"
              />
            )}
            <p className="hint">Nothing moves until you tap yes, and customers aren&apos;t told.</p>
          </>
        )}
      </section>

      <div className="day-bar">
        <Link className="day-arrow" href={`/plan?week=${addDays(week, -7)}`} aria-label="Earlier week">
          ‹
        </Link>
        <div className="day-title">
          <h2>Week of {formatShortDate(week)}</h2>
        </div>
        <Link className="day-arrow" href={`/plan?week=${addDays(week, 7)}`} aria-label="Later week">
          ›
        </Link>
      </div>
      {days.length === 0 && <p className="hint plan-empty">Nothing booked this week.</p>}
      <ul className="plan-days">
        {days.map((d) => (
          <li key={d.date}>
            <Link href={`/dashboard?day=${d.date}`} data-plan-day={d.date}>
              <span className="plan-day-head">
                <b>{d.date === today ? "Today" : formatLongDate(d.date)}</b>
                <span className="subtext">
                  {d.jobs.length} {d.jobs.length === 1 ? "stop" : "stops"}
                  {milesLabel(d.jobs, shop)}
                </span>
              </span>
              <span className="plan-names">{d.jobs.map((j) => customerDisplayName(j.customer)).join(" → ")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Shop = { lat: number; lon: number } | null;
const pointOf = ({ customer: c }: JobListItem) =>
  c.geo_status === "located" && c.geo_lat != null && c.geo_lon != null ? { lat: c.geo_lat, lon: c.geo_lon } : null;
const inOrder = (jobs: JobListItem[], shop: Shop) => suggestedOrder(shop, jobs.map((j) => ({ id: j.id, point: pointOf(j), item: j }))).map((s) => s.item);

function milesLabel(jobs: JobListItem[], shop: Shop) {
  const points = jobs.flatMap((j) => pointOf(j) ?? []);
  return shop && points.length > 0 ? ` · about ${roughDrivingMiles(roundTripMiles(shop, points))} mi` : "";
}

const ideaTitle = (i: PlanIdea) =>
  i.kind === "day" ? `${i.name}: ${weekdayName(i.from)} → ${weekdayName(i.to)}` : `${i.name}: start a week later`;
const ideaWhy = (i: PlanIdea) =>
  i.kind === "day"
    ? `You're already nearby on ${weekdayName(i.to)}s. Saves about ${roughDrivingMiles(i.milesSaved)} mi each time. First one ${formatShortDate(i.to)}.`
    : `${formatShortDate(i.to)} instead of ${formatShortDate(i.from)}, so your every-2-weeks stops don't all land in the same week.`;

async function firstDay(businessId: string, today: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .select("scheduled_date")
    .eq("business_id", businessId)
    .gte("scheduled_date", today)
    .neq("status", "cancelled")
    .order("scheduled_date")
    .limit(1);
  if (error) throw new Error(`Could not load your week: ${error.message}`);
  return data[0]?.scheduled_date ?? null;
}

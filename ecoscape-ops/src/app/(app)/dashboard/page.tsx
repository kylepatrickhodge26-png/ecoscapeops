import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Notice } from "@/components/notice";
import { requireMembership, type Membership } from "@/lib/auth";
import { getCrew, showAssignment } from "@/lib/crew";
import { customerDisplayName } from "@/lib/customers/schema";
import { addDays, formatLongDate, formatShortDate, isISODate, todayInTimeZone } from "@/lib/dates";
import { getShop, locatePendingCustomers } from "@/lib/geo/customers";
import { roundTripMiles } from "@/lib/geo/route";
import { buildRoute } from "@/lib/routes/build";
import { roughDrivingMiles } from "@/lib/routes/plan-week";
import { REPEAT_DAYS } from "@/lib/schedule/move";
import { createClient } from "@/lib/supabase/server";
import { getServiceArea } from "@/lib/weather/queries";

import { crewCustomerName } from "../my-jobs/crew-job-card";
import { WeatherCard } from "../overview/weather-card";
import { MovedNotice } from "../schedule/moved-notice";
import { countNeedingAttention, jobsBetween, type JobListItem } from "../schedule/queries";
import { AutoRainNotices, DayRainNotice } from "../weather/rain-notices";
import { RouteStops, type RouteStop } from "./route-stops";

export const metadata: Metadata = { title: "Route" };

const pointOf = (c: { geo_status: string; geo_lat: number | null; geo_lon: number | null }) =>
  c.geo_status === "located" && c.geo_lat != null && c.geo_lon != null ? { lat: c.geo_lat, lon: c.geo_lon } : null;

const dayName = (date: string, today: string) =>
  date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : formatLongDate(date);

const stopCount = (n: number) => `${n} ${n === 1 ? "stop" : "stops"}`;

// The app's one main screen: a day's route. The owner can flip between the days that have
// work; crew see their own stops for today.
export default async function RoutePage(props: PageProps<"/dashboard">) {
  const membership = await requireMembership();
  return membership.role === "owner" ? <OwnerRoute membership={membership} params={await props.searchParams} /> : <CrewRoute membership={membership} />;
}

// The nearest day with work on it, on or after a date (or before it).
async function nearestDay(businessId: string, from: string, direction: "onOrAfter" | "after" | "before"): Promise<string | null> {
  const supabase = await createClient();
  const query = supabase.from("jobs").select("scheduled_date").eq("business_id", businessId).neq("status", "cancelled");
  const { data, error } = await (
    direction === "before" ? query.lt("scheduled_date", from) : direction === "after" ? query.gt("scheduled_date", from) : query.gte("scheduled_date", from)
  )
    .order("scheduled_date", { ascending: direction !== "before" })
    .limit(1);
  if (error) throw new Error(`Could not load your days: ${error.message}`);
  return data[0]?.scheduled_date ?? null;
}

async function OwnerRoute({ membership, params }: { membership: Membership; params: Record<string, string | string[] | undefined> }) {
  const { business, user } = membership;
  const today = todayInTimeZone(business.time_zone);
  // The day asked for (or just moved to); otherwise today, or the next day with work.
  const asked = isISODate(params.day) ? params.day : params.notice === "moved" && isISODate(params.to) ? params.to : null;
  const day = asked ?? (await nearestDay(business.id, today, "onOrAfter")) ?? today;

  const supabase = await createClient();
  const { data: pending } = await supabase
    .from("jobs")
    .select("customer_id, customers!inner(geo_status)")
    .eq("business_id", business.id)
    .eq("scheduled_date", day)
    .eq("customers.geo_status", "pending");
  if (pending && pending.length > 0) {
    await locatePendingCustomers(business.id, { customerIds: [...new Set(pending.map((p) => p.customer_id))], budgetMs: 6_000 });
  }

  const [jobs, crew, shop, { data: routeDays, error }, before, after, attention] = await Promise.all([
    jobsBetween(business.id, day, day),
    getCrew(business.id, user.id),
    getShop(business.id),
    supabase.from("route_days").select("crew_member_id, start_address, start_lat, start_lon, manual_order").eq("business_id", business.id).eq("route_date", day),
    nearestDay(business.id, day, "before"),
    nearestDay(business.id, day, "after"),
    countNeedingAttention(business.id, today),
  ]);
  if (error) throw new Error(`Could not load the route: ${error.message}`);

  // Working solo, everything is one route. With a crew, one each, and one for unassigned work.
  const live = jobs.filter((j) => j.status !== "cancelled");
  const hasCrew = showAssignment(crew);
  const known = (id: string | null) => (id !== null && crew.some((c) => c.id === id) ? id : null);
  const people = hasCrew
    ? [
        ...crew.map((c) => ({ id: c.id as string | null, name: c.user_id === user.id ? "You" : c.name })),
        { id: null, name: "Unassigned" },
      ].filter((p) => live.some((j) => known(j.assigned_crew_member_id) === p.id))
    : [];
  const who = people.find((p) => (p.id ?? "none") === params.who) ?? people[0] ?? null;
  const mine = who ? live.filter((j) => known(j.assigned_crew_member_id) === who.id) : live;
  // (A solo owner's visits can be a mix of assigned to them and not; the order saved for the
  // group most of them are in is the one that counts.)
  const routeKey = who ? who.id : mine.length > 0 && mine.every((j) => known(j.assigned_crew_member_id) !== null) ? mine[0].assigned_crew_member_id : null;
  const route = buildRoute(mine, (j: JobListItem) => pointOf(j.customer), routeDays.find((d) => d.crew_member_id === routeKey), shop);

  const points = route.stops.flatMap((j) => pointOf(j.customer) ?? []);
  const startPoint = route.start?.isShop && shop ? { lat: shop.lat, lon: shop.lon } : null;
  const unplaced = shop ? route.stops.filter((j) => !pointOf(j.customer)) : [];
  const stops: RouteStop[] = route.stops.map((j) => ({
    id: j.id,
    status: j.status,
    service: j.service_name,
    customerName: customerDisplayName(j.customer),
    address: j.customer.property_address,
    access: j.customer.access_instructions,
    notes: j.customer.service_notes,
    point: pointOf(j.customer),
    href: `/schedule/jobs/${j.id}`,
    phone: j.customer.phone,
    move: { currentDate: j.scheduled_date, repeatsEvery: j.plan.active ? REPEAT_DAYS[j.plan.frequency] : null },
  }));
  const arrow = (to: string | null, label: string, sign: string) =>
    to ? (
      <Link className="day-arrow" href={`/dashboard?day=${to}`} aria-label={`${label}: ${formatShortDate(to)}`}>
        {sign}
      </Link>
    ) : (
      <span className="day-arrow off" aria-hidden="true">
        {sign}
      </span>
    );

  return (
    <div className="route-page">
      <div className="day-bar">
        {arrow(before, "Earlier day", "‹")}
        <div className="day-title">
          <h1>{dayName(day, today)}</h1>
          <div className="meta">
            {(day === today || day === addDays(today, 1)) && `${formatShortDate(day)} · `}
            {stopCount(stops.length)}
            {startPoint && points.length > 0 && ` · about ${roughDrivingMiles(roundTripMiles(startPoint, points))} mi`}
          </div>
        </div>
        {arrow(after, "Later day", "›")}
      </div>
      {day !== today && (
        <p className="day-back">
          <Link href={`/dashboard?day=${today}`}>Go to today</Link>
        </p>
      )}

      <MovedNotice params={params} jobs={jobs} businessName={business.name} />
      {params.notice === "route-error" && <Notice tone="error">That route change couldn&apos;t be saved. Please try again.</Notice>}
      <AutoRainNotices businessId={business.id} today={today} />
      {day >= today && (
        <Suspense fallback={null}>
          <DayRainNotice business={business} date={day} />
        </Suspense>
      )}
      {!shop && (
        <Notice tone="warn">
          <Link href="/settings">Set your shop address</Link> so your stops can be put in the best order.
        </Notice>
      )}
      {unplaced.length > 0 && (
        <Notice tone="warn">
          Not on the map, so {unplaced.length === 1 ? "it goes" : "they go"} last:{" "}
          {unplaced.map((j, i) => (
            <span key={j.id}>
              {i > 0 && ", "}
              <Link href={`/customers/${j.customer.id}/edit`}>{customerDisplayName(j.customer)}</Link>
            </span>
          ))}
          . Check the address.
        </Notice>
      )}

      {people.length > 1 && (
        <nav className="segmented route-who" aria-label="Whose route">
          {people.map((p) => (
            <Link key={p.id ?? "none"} href={`/dashboard?day=${day}&who=${p.id ?? "none"}`} aria-current={p === who ? "page" : undefined}>
              {p.name}
            </Link>
          ))}
        </nav>
      )}

      {stops.length > 0 ? (
        <RouteStops
          stops={stops}
          today={today}
          canFinish={day <= today}
          start={startPoint}
          route={route.canOrder ? { date: day, crewMemberId: routeKey, returnTo: "/dashboard" } : undefined}
        />
      ) : (
        <div className="panel">
          <div className="empty">
            <div className="big">{day === today ? "Nothing booked today" : "Nothing booked this day"}</div>
            {after && <Link href={`/dashboard?day=${after}`}>Next stops: {formatLongDate(after)}</Link>}
            {/* Nothing booked at all yet. */}
            {!after && !before && (
              <Link className="btn" href="/customers/new">
                + Add customer
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="route-foot">
        <Link className="btn secondary" href="/plan">
          Plan my week
        </Link>
        <Link className="btn secondary" href={`/schedule/new${day >= today ? `?date=${day}` : ""}`}>
          + Add a stop
        </Link>
      </div>
      {attention > 0 && (
        <p className="route-attention">
          <Link href="/schedule?view=list&filter=attention">
            {attention} old {attention === 1 ? "visit was" : "visits were"} never marked done ›
          </Link>
        </p>
      )}
    </div>
  );
}

// Crew: their own stops for today, with directions and Done. No prices or phone numbers.
async function CrewRoute({ membership }: { membership: Membership }) {
  const { business } = membership;
  const today = todayInTimeZone(business.time_zone);
  const supabase = await createClient();
  const [{ data: visits, error }, { data: settings, error: settingsError }, area] = await Promise.all([
    supabase.rpc("crew_route", { route_date: today }),
    supabase.rpc("crew_route_settings", { route_date: today }).maybeSingle(),
    getServiceArea(),
  ]);
  if (error || settingsError) throw new Error(`Could not load your route: ${(error ?? settingsError)!.message}`);
  const shop =
    settings?.shop_address && settings.shop_lat != null && settings.shop_lon != null
      ? { address: settings.shop_address, lat: settings.shop_lat, lon: settings.shop_lon }
      : null;
  const route = buildRoute(visits, pointOf, settings, shop);
  const stops: RouteStop[] = route.stops.map((j) => ({
    id: j.id,
    status: j.status,
    service: j.service_name,
    customerName: crewCustomerName(j),
    address: j.property_address,
    access: j.access_instructions,
    notes: j.service_notes,
    point: pointOf(j),
    href: `/my-jobs#job-${j.id}`,
  }));
  return (
    <div className="route-page">
      <div className="day-bar">
        <div className="day-title">
          <h1>Today</h1>
          <div className="meta">
            {formatShortDate(today)} · {stopCount(stops.length)}
          </div>
        </div>
      </div>
      {stops.length > 0 ? (
        <RouteStops stops={stops} today={today} canFinish start={route.start?.isShop && shop ? { lat: shop.lat, lon: shop.lon } : null} />
      ) : (
        <div className="panel">
          <div className="empty">
            <div className="big">Nothing on your route today</div>
          </div>
        </div>
      )}
      {area && <WeatherCard area={area} business={business} today={today} isOwner={false} />}
    </div>
  );
}

import Link from "next/link";

import { ActionButton } from "@/components/action-button";
import { StatusPill } from "@/components/job-status";
import { RouteArrows } from "@/components/route/route-arrows";
import type { RouteRef } from "@/components/route/route-fields";
import { RouteMap } from "@/components/route/route-map";
import { directionsLink } from "@/lib/maps";
import { isClosed, type JobStatus } from "@/lib/schedule/constants";
import { toE164 } from "@/lib/sms";

import { MoveVisit } from "../schedule/move-visit";
import { markStopDone } from "./actions";

export type RouteStop = {
  id: string;
  status: JobStatus;
  service: string;
  customerName: string;
  address: string;
  access: string;
  notes: string;
  point: { lat: number; lon: number } | null;
  // Where to see everything about the visit.
  href: string;
  // Left out for crew.
  phone?: string;
  move?: { currentDate: string; repeatsEvery: number | null };
};

// A day's route: the map, then every stop in order. The next one is open; tap any other to
// open it. Each has the few things you do at a stop, and nothing else.
export function RouteStops({
  stops,
  today,
  canFinish,
  start,
  route,
}: {
  stops: RouteStop[];
  today: string;
  // Not for a day that hasn't come yet.
  canFinish: boolean;
  start: { lat: number; lon: number } | null;
  // For the arrows that change the order (owner).
  route?: RouteRef;
}) {
  const next = stops.find((s) => !isClosed(s.status));
  const order = stops.map((s) => s.id);
  return (
    <div className="route-day" data-testid="route-day">
      <RouteMap
        label="The day's route on a map"
        start={start}
        stops={stops.flatMap((s, i) =>
          s.point ? [{ n: i + 1, name: s.customerName, ...s.point, done: isClosed(s.status), next: s === next }] : [],
        )}
      />
      <ol className="stop-list" aria-label="Stops in order">
        {stops.map((s, i) => {
          const done = isClosed(s.status);
          const mobile = toE164(s.phone);
          return (
            <li key={s.id} data-stop={s.id}>
              {/* The key opens the next stop when the one before it is done. */}
              <details key={s === next ? "next" : "other"} name="stop" open={s === next} className={`stop${done ? " done" : ""}`}>
                <summary>
                  <span className={`stop-number${s === next ? " next" : ""}`}>{done ? "✓" : i + 1}</span>
                  <span className="stop-who">
                    <b>{s.customerName}</b>
                    <span className="subtext">{s.address || s.service}</span>
                  </span>
                  {s.status !== "scheduled" && s.status !== "assigned" && <StatusPill status={s.status} />}
                </summary>
                <div className="stop-body">
                  <div className="stop-service">{s.service}</div>
                  {s.access && <div className="notice compact">Access: {s.access}</div>}
                  {s.notes && <div className="notice compact pre-line">Notes: {s.notes}</div>}
                  <div className="stop-main">
                    {s.address && (
                      <a className={`btn${done ? " secondary" : ""}`} href={directionsLink(s.address)} target="_blank" rel="noopener noreferrer">
                        Directions
                      </a>
                    )}
                    {!done && canFinish && (
                      <ActionButton action={markStopDone.bind(null, s.id)} label="Done" pendingLabel="Saving…" className="btn secondary" />
                    )}
                  </div>
                  <div className="stop-small">
                    {s.phone && <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>Call</a>}
                    {mobile && <a href={`sms:${mobile}`}>Text</a>}
                    <Link href={s.href}>Details</Link>
                    {route && !done && stops.length > 1 && <RouteArrows route={route} order={order} jobId={s.id} label={s.customerName} />}
                  </div>
                  {s.move && !done && (
                    <MoveVisit
                      jobId={s.id}
                      currentDate={s.move.currentDate}
                      today={today}
                      repeatsEvery={s.move.repeatsEvery}
                      back="/dashboard"
                      label="Move to another day"
                    />
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

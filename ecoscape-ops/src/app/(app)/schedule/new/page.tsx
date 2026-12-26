import type { Metadata } from "next";
import Link from "next/link";

import { requireOwner } from "@/lib/auth";
import { assigneeOptions, getCrew, showAssignment } from "@/lib/crew";
import { customerDisplayName } from "@/lib/customers/schema";
import { isISODate, todayInTimeZone } from "@/lib/dates";
import { bestDays } from "@/lib/routes/best-day";
import { getRegularStops } from "@/lib/routes/regulars";
import { createClient } from "@/lib/supabase/server";

import { BookingForm, type BookingCustomer } from "./booking-form";

export const metadata: Metadata = { title: "Book a job" };

export default async function NewBookingPage(props: PageProps<"/schedule/new">) {
  const { business, user } = await requireOwner();
  const params = await props.searchParams;
  const today = todayInTimeZone(business.time_zone);

  const supabase = await createClient();
  const [{ data, error }, regulars] = await Promise.all([
    supabase
      .from("customers")
      .select("id, first_name, last_name, phone, email, preferred_day, status, geo_lat, geo_lon")
      .eq("business_id", business.id),
    getRegularStops(business.id),
  ]);
  if (error) throw new Error(`Could not load customers: ${error.message}`);

  const customers: BookingCustomer[] = data
    .map((c) => ({
      id: c.id,
      name: customerDisplayName(c),
      preferredDay: c.preferred_day,
      inactive: c.status !== "active",
      bestDays: c.geo_lat == null || c.geo_lon == null ? [] : bestDays({ lat: c.geo_lat, lon: c.geo_lon }, regulars, c.id),
    }))
    .sort((a, b) => Number(a.inactive) - Number(b.inactive) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  const crew = await getCrew(business.id, user.id);
  const assignees = showAssignment(crew) ? assigneeOptions(crew, user.id) : undefined;

  const presetCustomer = customers.find((c) => c.id === params.customer)?.id ?? "";
  const presetDate = isISODate(params.date) && params.date >= today ? params.date : "";

  return (
    <>
      <div className="pagehead">
        <div>
          <Link className="backlink" href={presetCustomer ? `/customers/${presetCustomer}` : "/schedule"}>
            ← {presetCustomer ? "Customer" : "Schedule"}
          </Link>
          <h1>Book a job</h1>
        </div>
      </div>
      {customers.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <div className="big">Add a customer first</div>
            <p>Jobs are booked for a customer.</p>
            <Link className="btn small" href="/customers/new">
              + Add customer
            </Link>
          </div>
        </div>
      ) : (
        <BookingForm
          customers={customers}
          assignees={assignees}
          today={today}
          presetCustomer={presetCustomer}
          presetDate={presetDate}
        />
      )}
    </>
  );
}

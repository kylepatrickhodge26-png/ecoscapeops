import "server-only";

import { customerDisplayName } from "@/lib/customers/schema";
import { CLOSED_STATUSES } from "@/lib/schedule/constants";
import { createClient } from "@/lib/supabase/server";

import type { RegularVisit } from "./plan-week";

// Everyone with a repeat service that's running, with their next visit that can still move,
// grouped by who does them (each person's days are planned on their own). People whose
// address isn't on the map are left out.
export async function getRegularVisits(businessId: string, today: string): Promise<RegularVisit[][]> {
  const supabase = await createClient();
  const [{ data: plans, error }, { data: jobs, error: jobsError }] = await Promise.all([
    supabase
      .from("service_plans")
      .select("id, frequency, start_date, next_visit_date, customer:customers!inner(id, first_name, last_name, phone, email, geo_lat, geo_lon)")
      .eq("business_id", businessId)
      .eq("active", true)
      .eq("paused", false)
      .neq("frequency", "one_time")
      .eq("customers.geo_status", "located")
      .order("created_at"),
    supabase
      .from("jobs")
      .select("id, service_plan_id, scheduled_date, status, assigned_crew_member_id")
      .eq("business_id", businessId)
      .gt("scheduled_date", today)
      .not("status", "in", `(${CLOSED_STATUSES.join(",")})`)
      .order("scheduled_date")
      .limit(1000),
  ]);
  if (error || jobsError) throw new Error(`Could not load regular visits: ${(error ?? jobsError)!.message}`);

  const groups = new Map<string | null, RegularVisit[]>();
  for (const plan of plans) {
    const next = jobs.find((j) => j.service_plan_id === plan.id);
    const { geo_lat: lat, geo_lon: lon } = plan.customer;
    if (!next || lat == null || lon == null) continue;
    const group = groups.get(next.assigned_crew_member_id) ?? [];
    group.push({
      customerId: plan.customer.id,
      name: customerDisplayName(plan.customer),
      frequency: plan.frequency,
      regularDate: plan.next_visit_date ?? plan.start_date,
      jobId: next.id,
      nextDate: next.scheduled_date,
      point: { lat, lon },
    });
    groups.set(next.assigned_crew_member_id, group);
  }
  return [...groups.values()];
}

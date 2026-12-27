import "server-only";

import { weekdayOf } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

import type { RegularStop } from "./best-day";

// Everyone with a repeat service whose address has been placed on the map, and the weekday
// they're on (see bestDays). A service paused for the season still counts: they'll be back
// on that day. The next visit's date follows any move to a new regular day.
export async function getRegularStops(businessId: string): Promise<RegularStop[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_plans")
    .select("customer_id, start_date, next_visit_date, customers!inner(geo_lat, geo_lon)")
    .eq("business_id", businessId)
    .eq("active", true)
    .neq("frequency", "one_time")
    .eq("customers.geo_status", "located");
  if (error) throw new Error(`Could not load regular visits: ${error.message}`);
  return data.flatMap(({ customer_id, start_date, next_visit_date, customers: { geo_lat: lat, geo_lon: lon } }) =>
    lat == null || lon == null ? [] : [{ customerId: customer_id, weekday: weekdayOf(next_visit_date ?? start_date), point: { lat, lon } }],
  );
}

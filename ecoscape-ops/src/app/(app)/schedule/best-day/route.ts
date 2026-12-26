import { NextResponse, type NextRequest } from "next/server";

import { getUser } from "@/lib/auth";
import { getShop } from "@/lib/geo/customers";
import { lookUpAddress } from "@/lib/geo/lookup";
import { bestDays, type BestDayAnswer } from "@/lib/routes/best-day";
import { getRegularStops } from "@/lib/routes/regulars";
import { createClient } from "@/lib/supabase/server";

// The best day for an address that isn't saved yet: Add customer asks as soon as the address
// has been typed, so the owner can offer a day while they're still on the phone.
//
// A Route Handler rather than a Server Action so that a slow address lookup never holds up
// saving the customer (the app sends Server Actions one at a time).
const answer = (body: BestDayAnswer, status = 200) => NextResponse.json(body, { status });
const nothing = (status = 200) => answer({ fits: [] }, status);

export async function POST(request: NextRequest) {
  // Only from the app's own pages.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return nothing(403);

  const user = await getUser();
  if (!user) return nothing(401);
  const supabase = await createClient();
  const { data: member } = await supabase.from("business_members").select("role, business_id").eq("user_id", user.id).maybeSingle();
  if (!member || member.role !== "owner") return nothing(403);

  const body: unknown = await request.json().catch(() => null);
  const address = body && typeof body === "object" && "address" in body && typeof body.address === "string" ? body.address.trim() : "";
  if (address === "" || address.length > 300) return nothing();

  // Nothing to compare with yet: don't bother the geocoder.
  const [shop, regulars] = await Promise.all([getShop(member.business_id), getRegularStops(member.business_id)]);
  if (!shop || regulars.length === 0) return nothing();

  const place = await lookUpAddress(address, shop);
  switch (place.status) {
    case "located":
      return answer({ fits: bestDays(place, regulars) });
    case "unavailable":
      return answer({ fits: [], problem: "The address lookup isn't answering right now, so we can't suggest a day." });
    case "not_found":
      return answer({ fits: [], problem: "We couldn't find that address, so we can't suggest a day. Check the street and town." });
    case "flagged":
      return answer({ fits: [], problem: `That address matched “${place.matchedAddress}”, so we can't suggest a day. Check the street and town.` });
  }
}

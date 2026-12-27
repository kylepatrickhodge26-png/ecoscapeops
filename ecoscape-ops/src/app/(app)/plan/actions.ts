"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { requireOwner } from "@/lib/auth";
import { isISODate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

const Moves = z.array(z.object({ jobId: z.uuid(), to: z.string().refine(isISODate) })).min(1).max(40);

export type PlanState = { error?: string };

// Says yes to one idea, or to all of them: each visit moves to its new day and the
// customer's later visits line up behind it. The database checks they're this owner's.
export async function acceptIdeas(moves: { jobId: string; to: string }[]): Promise<PlanState> {
  await requireOwner();
  const parsed = Moves.safeParse(moves);
  if (!parsed.success) return { error: "Please reload the page and try again." };
  const supabase = await createClient();
  let done = 0;
  for (const { jobId, to } of parsed.data) {
    const { error } = await supabase.rpc("move_visits", { job_ids: [jobId], new_date: to, move_later: true });
    if (error) {
      console.error("Accepting a plan idea failed", error);
      if (done === 0) return { error: "We couldn't move that. Reload the page and try again." };
      break;
    }
    done++;
  }
  redirect(`/plan?moved=${done}${done < parsed.data.length ? `&left=${parsed.data.length - done}` : ""}`);
}

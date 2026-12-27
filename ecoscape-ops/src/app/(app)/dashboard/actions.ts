"use server";

import { finishJob } from "../time-clock/actions";

// Done, straight from the route: the owner for any visit, crew for their own (the database
// checks). If someone is clocked in to it, that clocks them out too.
export async function markStopDone(jobId: string): Promise<{ error?: string }> {
  return finishJob(jobId, true);
}

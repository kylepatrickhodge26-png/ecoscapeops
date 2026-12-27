import type { Metadata } from "next";
import Link from "next/link";

import { requireOwner } from "@/lib/auth";
import { todayInTimeZone } from "@/lib/dates";

import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import customers" };

export default async function ImportCustomersPage() {
  const { business } = await requireOwner();
  return (
    <>
      <div className="pagehead">
        <div>
          <Link className="backlink" href="/customers">
            ← Customers
          </Link>
          <h1>Import customers</h1>
          <div className="meta">Bring in the customers you already have, and their weekly visits, all at once.</div>
        </div>
      </div>
      <ImportForm today={todayInTimeZone(business.time_zone)} />
    </>
  );
}

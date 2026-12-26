"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";

import {
  IMPORT_ROLES,
  IMPORT_ROLE_LABELS,
  buildImport,
  firstVisitFor,
  isImportRole,
  suggestedFirstWeek,
  workLabel,
  type ImportRole,
} from "@/lib/customers/import";
import { customerDisplayName } from "@/lib/customers/schema";
import { formatShortDate } from "@/lib/dates";

import { importCustomers, type ImportState } from "../actions";

const EXAMPLE = `Name, Phone, Address, Service, Day, Price
John Smith, 631-555-0100, 12 Main St Lake Ronkonkoma, Mowing, Thu, $45
Karen Lopez, 631-555-0101, 40 Oak Ave Lake Grove, Mowing, Mon, $50`;

const PREVIEW_ROWS = 25;

// Paste a list (or pick a CSV file), check the columns, see who'll be added, add them all.
// A list with a day and a price for each customer books their repeat visits too.
export function ImportForm({ today }: { today: string }) {
  const [state, formAction, pending] = useActionState<ImportState, FormData>(importCustomers, {});
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState("");
  // The owner's own choices; until then, what's worked out from the list.
  const [roles, setRoles] = useState<ImportRole[] | null>(null);
  const [hasHeader, setHasHeader] = useState<boolean | null>(null);
  const [columnsOpen, setColumnsOpen] = useState<boolean | null>(null);
  const [firstWeek, setFirstWeek] = useState(() => suggestedFirstWeek(today));

  const result = useMemo(
    () => (text.trim() ? buildImport(text, { roles: roles ?? undefined, hasHeader: hasHeader ?? undefined }) : null),
    [text, roles, hasHeader],
  );

  const booked = result ? result.rows.filter((r) => r.work).length : 0;
  const withEmail = result?.rows.some((r) => r.email) ?? false;
  const withVisits = result?.roles.includes("day") ?? false;
  const used = result?.roles.filter((r) => r !== "skip").length ?? 0;

  const newList = (value: string) => {
    setText(value);
    setRoles(null);
    setHasHeader(null);
    setColumnsOpen(null);
  };

  return (
    <form action={formAction} className="panel panel-body import-form">
      {state.error && (
        <div className="notice error" role="alert">
          {state.error}
        </div>
      )}

      <div className="field">
        <label htmlFor="import-text">Paste your list</label>
        <textarea
          id="import-text"
          name="text"
          rows={8}
          value={text}
          onChange={(e) => newList(e.target.value)}
          placeholder={EXAMPLE}
          spellCheck={false}
        />
        <div className="hint">
          One customer per line. Copy the rows straight from a spreadsheet (Excel, Google Sheets, Numbers), with the column
          names if it has them. If it says each customer&apos;s day and price, their weekly visits are booked too.
        </div>
      </div>
      <div className="field">
        <label htmlFor="import-file">Or choose a spreadsheet saved as a CSV file</label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 1_000_000) {
              setFileNote("That file is too big. Save fewer rows (up to 500 customers) and try again.");
              return;
            }
            newList(await file.text());
            setFileNote(`Loaded ${file.name}.`);
          }}
        />
        {fileNote && <div className="hint">{fileNote}</div>}
      </div>

      {result && result.columns > 0 && (
        <>
          <input type="hidden" name="roles" value={JSON.stringify(result.roles)} />
          <input type="hidden" name="has_header" value={result.hasHeader ? "1" : "0"} />

          {/* Folded when the list has column names we know; open when they had to be guessed. */}
          <details className="more-details import-check" open={columnsOpen ?? !result.hasHeader} onToggle={(e) => setColumnsOpen(e.currentTarget.open)}>
            <summary>
              Check the columns ({used} used, {result.roles.length - used} left out)
            </summary>
            <div className="more-details-body">
              <label className="checkbox">
                <input type="checkbox" checked={result.hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> The first
                row is column names, not a customer
              </label>
              <div className="import-columns">
                {result.roles.map((role, c) => (
                  <div className="field" key={c}>
                    <label htmlFor={`import-col-${c}`}>
                      Column {c + 1}
                      {result.names[c] && `: ${result.names[c]}`}
                    </label>
                    <select
                      id={`import-col-${c}`}
                      value={role}
                      onChange={(e) => {
                        const next = [...result.roles];
                        next[c] = isImportRole(e.target.value) ? e.target.value : "skip";
                        setRoles(next);
                      }}
                    >
                      {IMPORT_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {IMPORT_ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </details>

          <h3 className="import-heading">
            {result.rows.length} {result.rows.length === 1 ? "customer" : "customers"} ready to add
          </h3>
          {booked > 0 && (
            <div className="field import-first-week">
              <label htmlFor="first_week">Start the visits the week of</label>
              <input id="first_week" name="first_week" type="date" min={today} value={firstWeek} onChange={(e) => setFirstWeek(e.target.value)} />
              <div className="hint">
                {booked} {booked === 1 ? "customer gets" : "customers get"} repeat visits, each starting on their own day that week.
              </div>
            </div>
          )}
          {result.rows.length > 0 && (
            <div className="table-scroll">
              <table className="import-preview">
                <thead>
                  <tr>
                    <th>Name</th>
                    {withVisits && <th>Visits</th>}
                    <th>Phone</th>
                    {withEmail && <th>Email</th>}
                    <th>Address</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.slice(0, PREVIEW_ROWS).map((r) => (
                    <tr key={r.line}>
                      <td>
                        <b>{customerDisplayName(r) || "—"}</b>
                        {r.warning && <div className="field-error">{r.warning}</div>}
                      </td>
                      {withVisits && (
                        <td>
                          {r.work ? (
                            <>
                              {workLabel(r.work)}
                              {firstWeek && <div className="subtext nowrap">from {formatShortDate(firstVisitFor(r.work.day, firstWeek, today))}</div>}
                            </>
                          ) : (
                            <span className="subtext">None ({r.notBooked})</span>
                          )}
                        </td>
                      )}
                      <td className="nowrap">{r.phone || "—"}</td>
                      {withEmail && <td>{r.email || "—"}</td>}
                      <td>{r.property_address || "—"}</td>
                      <td className="import-notes">{r.service_notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.rows.length > PREVIEW_ROWS && <p className="hint">…and {result.rows.length - PREVIEW_ROWS} more.</p>}
          {result.skipped.length > 0 && (
            <div className="notice warn">
              {result.skipped.length} {result.skipped.length === 1 ? "row is" : "rows are"} left out:{" "}
              {result.skipped
                .slice(0, 5)
                .map((s) => `line ${s.line} (${s.reason.toLowerCase()})`)
                .join(", ")}
              {result.skipped.length > 5 ? ", …" : "."}
            </div>
          )}
          <p className="hint">
            Anyone already in your customers (same phone number, or same name and address) isn&apos;t added again, so importing
            the same list twice adds no one twice.{" "}
            {withVisits
              ? "If they have no repeat visits yet, theirs are booked; if they do, nothing about them changes."
              : "You can book each customer's work from their page afterwards."}{" "}
            Your crew can see the notes, so check there&apos;s nothing in them you&apos;d rather keep to yourself.
          </p>
        </>
      )}

      <div className="form-actions">
        <Link className="btn secondary" href="/customers">
          Cancel
        </Link>
        <button className="btn" type="submit" disabled={pending || !result || result.rows.length === 0}>
          {pending
            ? "Adding…"
            : result && result.rows.length > 0
              ? `Add ${result.rows.length} ${result.rows.length === 1 ? "customer" : "customers"}${booked > 0 ? " & book their visits" : ""}`
              : "Add customers"}
        </button>
      </div>
    </form>
  );
}

// Importing customers: a list pasted from a spreadsheet, or a spreadsheet saved as a CSV
// file, one customer per row. The same code builds the preview in the browser and the
// customers on the server, so what's shown is what's added.
//
// A list that also says what day each customer is on and what they pay (the owner's own
// route sheet) books their repeat visits in the same step.
import { addDays, nextWeekdayOnOrAfter, weekdayOf } from "@/lib/dates";
import { PREFERRED_DAYS, PREFERRED_DAY_LABELS, type PreferredDay } from "@/lib/customers/schema";
import type { REPEAT_FREQUENCIES } from "@/lib/schedule/service";

export const IMPORT_ROLES = [
  "name",
  "first_name",
  "last_name",
  "phone",
  "email",
  "address",
  "city",
  "state",
  "zip",
  "notes",
  "service",
  "how_often",
  "day",
  "price",
  "skip",
] as const;
export type ImportRole = (typeof IMPORT_ROLES)[number];
export const IMPORT_ROLE_LABELS: Record<ImportRole, string> = {
  name: "Full name",
  first_name: "First name",
  last_name: "Last name",
  phone: "Phone",
  email: "Email",
  address: "Street address",
  city: "Town or city",
  state: "State",
  zip: "ZIP code",
  notes: "Notes",
  service: "Service",
  how_often: "How often",
  day: "Day of the week",
  price: "Price per visit",
  skip: "Leave out",
};
export const isImportRole = (v: unknown): v is ImportRole => typeof v === "string" && (IMPORT_ROLES as readonly string[]).includes(v);

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_CHARS = 500_000;

// The repeat visits to book for a customer as they're added.
export type ImportWork = {
  service_name: string;
  price: number;
  frequency: (typeof REPEAT_FREQUENCIES)[number];
  day: PreferredDay;
};

export type ImportRow = {
  line: number;
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  property_address: string;
  service_notes: string;
  // Something left out of this row (shown in the preview).
  warning?: string;
  // When the list has a day of the week: the visits to book, or why none are.
  work?: ImportWork;
  notBooked?: string;
};
export type ImportSkip = { line: number; reason: string };
export type ImportResult = {
  roles: ImportRole[];
  // The list's own column names, when it has them.
  names: string[];
  hasHeader: boolean;
  columns: number;
  rows: ImportRow[];
  skipped: ImportSkip[];
};

// Mirrors the customers table's email check.
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/i;
const cut = (v: string, max: number) => v.trim().slice(0, max);

// Rows of cells. Tabs when it was copied from a spreadsheet; otherwise commas, with
// "quoted, values" and "" for a quote, as in a CSV file.
export function splitRows(text: string): string[][] {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const lines = clean.split("\n");
  const sep = lines.some((l) => l.includes("\t")) ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows;
}

const HEADERS: [RegExp, ImportRole][] = [
  [/^(first|first ?name|given ?name|fname)$/i, "first_name"],
  [/^(last|last ?name|surname|family ?name|lname)$/i, "last_name"],
  [/^(name|full ?name|customer|client|customer ?name|client ?name|contact|contact ?name)$/i, "name"],
  [/(phone|mobile|cell|tel\b|number)/i, "phone"],
  [/e-?mail/i, "email"],
  [/^(address|street|street ?address|property|property ?address|service ?address|address ?1|address line ?1|location)$/i, "address"],
  [/^(city|town)$/i, "city"],
  [/^(state|st|province)$/i, "state"],
  [/^(zip|zip ?code|postal ?code|postcode)$/i, "zip"],
  [/(note|comment|gate|instruction|access)/i, "notes"],
  [/^(services?|service ?type|work|jobs?|job ?type)$/i, "service"],
  [/^(type|client ?type|customer ?type|frequency|how ?often|repeats?)$/i, "how_often"],
  [/^(days?|day ?of ?(the ?)?week|weekday|(route|service|visit|mowing|preferred|regular) ?day)$/i, "day"],
  [/\b(price|rate|cost|charge|amount)\b|\bper (visit|cut|mow)/i, "price"],
];

export function roleFromHeader(cell: string): ImportRole | null {
  const word = cell.trim().replace(/[:#*]/g, "").trim();
  for (const [pattern, role] of HEADERS) if (pattern.test(word)) return role;
  return null;
}

// Column names in the first row: most of its cells name a column we know.
export function headerRoles(row: string[]): ImportRole[] | null {
  const roles = row.map(roleFromHeader);
  const known = roles.filter(Boolean).length;
  const filled = row.filter((c) => c !== "").length;
  if (known === 0 || known * 2 < filled) return null;
  return roles.map((r) => r ?? "skip");
}

const digitsOf = (v: string) => v.replace(/\D/g, "");
const looksLikePhone = (v: string) => digitsOf(v).length >= 7 && digitsOf(v).length <= 15 && !/[a-z]{3,}/i.test(v.replace(/\b(ext|x)\b/gi, ""));
const looksLikeEmail = (v: string) => v.includes("@");
const looksLikeAddress = (v: string) => /^\d+[a-z]?\s+\S+/i.test(v);
const looksLikeZip = (v: string) => /^\d{5}(-\d{4})?$/.test(v);
const looksLikeState = (v: string) => /^[A-Z]{2}$/i.test(v);

// "Thu", "thurs", "Thursday", "Thursdays" → "thursday". Sunday is understood too, but can't
// be a regular day (see the customers' preferred day).
const DAY_NAMES = ["sunday", ...PREFERRED_DAYS] as const;
export function parseDay(text: string): (typeof DAY_NAMES)[number] | null {
  const match = /^(sun|mon|tue|wed|thu|fri|sat)(s|rs?|nes|ur)?(day)?s?\.?$/i.exec(text.trim());
  return match ? DAY_NAMES.find((d) => d.startsWith(match[1].toLowerCase()))! : null;
}

// "$30.00", "30", "$1,250 per visit" → a number; anything else ("ask Kyle") is null.
export function parsePrice(text: string): number | null {
  const match = /^\$?\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:(?:\/|per|each|a)\s*\w*)?$/i.exec(text.trim().replace(/(\d),(?=\d{3}\b)/g, "$1"));
  return match ? Number(match[1]) : null;
}

// How often, in the owner's own words. "none": they said it isn't a repeat customer.
// null: it doesn't say (or it's about something else, like "Residential").
export function parseHowOften(text: string): ImportWork["frequency"] | "none" | null {
  const v = text.trim().toLowerCase();
  if (/occasional|one[- ]?time|\bonce\b(?! (a|per) week)|as needed|on call|whenever|sometimes/.test(v)) return "none";
  if (/bi-?weekly|(every )?other week|every (2|two)|2 weeks/.test(v)) return "biweekly";
  if (/tri-?weekly|every (3|three|third)|3 weeks/.test(v)) return "triweekly";
  if (/regular|weekly|every week|(once )?(a|per) week/.test(v)) return "weekly";
  return null;
}

// "mowing, weeding, leaf cleanup" → what's booked each visit (the mowing, or the first thing
// listed) and the rest.
export function splitServices(text: string): { main: string; others: string[] } {
  const all = text
    .split(/[,;\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
  const main = all.find((v) => /\bmow|\blawn|\bgrass/i.test(v)) ?? all[0] ?? "";
  return { main: main.charAt(0).toUpperCase() + main.slice(1), others: all.filter((v) => v !== main) };
}

// No column names: guess each column from what's in it.
export function guessRoles(rows: string[][], columns: number): ImportRole[] {
  const roles: ImportRole[] = [];
  for (let c = 0; c < columns; c++) {
    const values = rows.map((r) => r[c] ?? "").filter((v) => v !== "");
    const most = (test: (v: string) => boolean) => values.length > 0 && values.filter(test).length * 2 > values.length;
    if (values.length === 0) roles.push("skip");
    else if (most(looksLikeEmail)) roles.push("email");
    else if (most(looksLikeZip)) roles.push("zip");
    else if (most((v) => v.startsWith("$") && parsePrice(v) !== null)) roles.push("price");
    else if (most((v) => parseDay(v) !== null)) roles.push("day");
    else if (most(looksLikePhone)) roles.push("phone");
    else if (most(looksLikeAddress)) roles.push("address");
    else if (most(looksLikeState)) roles.push("state");
    else if (!roles.includes("name")) roles.push("name");
    else if (roles.includes("address") && !roles.includes("city")) roles.push("city");
    else roles.push("notes");
  }
  return roles;
}

// "John Smith" → John / Smith; "Smith, John" → John / Smith; "Cher" → Cher.
export function splitName(full: string): { first: string; last: string } {
  const name = full.trim().replace(/\s+/g, " ");
  const comma = name.match(/^([^,]+),\s*(.+)$/);
  if (comma) return { first: comma[2], last: comma[1] };
  const space = name.lastIndexOf(" ");
  return space > 0 ? { first: name.slice(0, space), last: name.slice(space + 1) } : { first: name, last: "" };
}

// The visits a row asks for, or why there are none to book.
function readWork(service: string, howOften: string, dayText: string, priceText: string): Pick<ImportRow, "work" | "notBooked"> {
  const frequency = parseHowOften(howOften) ?? "weekly";
  if (frequency === "none") return { notBooked: "not a repeat customer" };
  const day = parseDay(dayText);
  if (day === null) return { notBooked: "no set day" };
  if (day === "sunday") return { notBooked: "Sunday can't be a regular day" };
  const price = parsePrice(priceText);
  if (price === null) return { notBooked: "no price" };
  return { work: { service_name: cut(service, 100) || "Mowing", price, frequency, day } };
}

// The first visit for someone on this day, in the chosen week (and never before today).
export function firstVisitFor(day: PreferredDay, weekOf: string, today: string): string {
  const monday = addDays(weekOf, -((weekdayOf(weekOf) + 6) % 7));
  const date = addDays(monday, PREFERRED_DAYS.indexOf(day));
  return date >= today ? date : addDays(date, 7);
}

// The week to suggest: next week, or over the winter the first full week of April, when
// mowing starts again.
export function suggestedFirstWeek(today: string): string {
  const [year, month, dayOfMonth] = today.split("-").map(Number);
  const winter = month <= 3 || month === 12 || (month === 11 && dayOfMonth >= 15);
  return winter ? nextWeekdayOnOrAfter(`${month >= 11 ? year + 1 : year}-04-01`, 1) : nextWeekdayOnOrAfter(addDays(today, 1), 1);
}

const EVERY: Record<ImportWork["frequency"], string> = { weekly: "every", biweekly: "every other", triweekly: "every third" };
// "Mowing every Thursday, $30"
export const workLabel = (w: ImportWork) =>
  `${w.service_name} ${EVERY[w.frequency]} ${PREFERRED_DAY_LABELS[w.day]}, $${Number.isInteger(w.price) ? w.price : w.price.toFixed(2)}`;

// The rows to add (and the ones left out), using the given columns, or ones worked out
// from the list itself.
export function buildImport(text: string, given?: { roles?: ImportRole[]; hasHeader?: boolean }): ImportResult {
  const all = splitRows(text.slice(0, MAX_IMPORT_CHARS));
  const columns = Math.max(0, ...all.map((r) => r.length));
  const detected = all.length > 0 ? headerRoles(all[0]) : null;
  const hasHeader = given?.hasHeader ?? detected !== null;
  const body = all.map((cells, i) => ({ cells, line: i + 1 })).slice(hasHeader ? 1 : 0);
  const filledRows = body.filter((r) => r.cells.some((c) => c !== ""));
  const roles: ImportRole[] =
    given?.roles && given.roles.length > 0
      ? Array.from({ length: columns }, (_, c) => given.roles?.[c] ?? "skip")
      : hasHeader && detected
        ? Array.from({ length: columns }, (_, c) => detected[c] ?? "skip")
        : guessRoles(
            filledRows.map((r) => r.cells),
            columns,
          );

  const booksVisits = roles.includes("day");
  const rows: ImportRow[] = [];
  const skipped: ImportSkip[] = [];
  for (const { cells, line } of filledRows) {
    if (rows.length >= MAX_IMPORT_ROWS) {
      skipped.push({ line, reason: `Over the ${MAX_IMPORT_ROWS}-row limit` });
      continue;
    }
    const pick = (role: ImportRole) =>
      roles
        .map((r, c) => (r === role ? (cells[c] ?? "") : ""))
        .filter((v) => v !== "")
        .join(" ");
    let first = pick("first_name");
    let last = pick("last_name");
    const full = pick("name");
    if (full && !first && !last) ({ first, last } = splitName(full));
    else if (full && !first) first = full;
    const email = pick("email").toLowerCase();
    const town = [pick("city"), [pick("state").toUpperCase(), pick("zip")].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const address = [pick("address"), town].filter(Boolean).join(", ");
    const services = splitServices(pick("service"));
    const visits = booksVisits ? readWork(services.main, pick("how_often"), pick("day"), pick("price")) : {};
    // Whatever isn't booked is kept in their notes. (Never prices: crew see the notes.)
    const extra = visits.work
      ? services.others.length > 0 && `Also: ${services.others.join(", ")}`
      : services.main !== "" && `Services: ${[services.main, ...services.others].join(", ")}`;
    const row: ImportRow = {
      line,
      first_name: cut(first, 100),
      last_name: cut(last, 100),
      phone: cut(pick("phone"), 40),
      email: email && EMAIL_PATTERN.test(email) && email.length <= 254 ? email : "",
      property_address: cut(address, 300),
      service_notes: cut([pick("notes"), extra].filter(Boolean).join("\n"), 2000),
      ...visits,
    };
    if (email && !row.email) row.warning = `Email "${cut(email, 60)}" left out (it doesn't look like an email)`;
    if (!row.first_name && !row.last_name && !row.phone && !row.email) {
      skipped.push({ line, reason: "No name, phone or email" });
      continue;
    }
    rows.push(row);
  }
  return { roles, names: hasHeader ? (all[0] ?? []) : [], hasHeader, columns, rows, skipped };
}

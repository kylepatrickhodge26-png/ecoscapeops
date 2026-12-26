import { describe, expect, it } from "vitest";

import {
  MAX_IMPORT_ROWS,
  buildImport,
  firstVisitFor,
  guessRoles,
  headerRoles,
  parseDay,
  parseHowOften,
  parsePrice,
  splitName,
  splitRows,
  splitServices,
  suggestedFirstWeek,
  workLabel,
} from "./import";

describe("splitting a pasted list or a CSV file", () => {
  it("uses tabs when it came from a spreadsheet", () => {
    expect(splitRows("John Smith\t631-555-0100\nKaren Lopez\t631-555-0101")).toEqual([
      ["John Smith", "631-555-0100"],
      ["Karen Lopez", "631-555-0101"],
    ]);
  });
  it("uses commas otherwise, with quoted values and Windows line endings", () => {
    expect(splitRows('Name,Address\r\n"Smith, John","12 Main St, Lake Ronkonkoma"\r\n"Bob ""Bud"" Jones",3 Elm St')).toEqual([
      ["Name", "Address"],
      ["Smith, John", "12 Main St, Lake Ronkonkoma"],
      ['Bob "Bud" Jones', "3 Elm St"],
    ]);
  });
});

describe("working out the columns", () => {
  it("reads column names in the first row", () => {
    expect(headerRoles(["First Name", "Last Name", "Mobile", "E-mail", "Street Address", "Gate code"])).toEqual([
      "first_name",
      "last_name",
      "phone",
      "email",
      "address",
      "notes",
    ]);
  });
  it("doesn't take a row of customers for column names", () => {
    expect(headerRoles(["John Smith", "631-555-0100", "12 Main St"])).toBeNull();
  });
  it("guesses columns from what's in them when there are no names", () => {
    const rows = [
      ["John Smith", "631-555-0100", "12 Main St", "john@example.com"],
      ["Karen Lopez", "(631) 555-0101", "40 Oak Ave", "karen@example.com"],
    ];
    expect(guessRoles(rows, 4)).toEqual(["name", "phone", "address", "email"]);
  });
});

describe("splitting a full name", () => {
  it.each([
    ["John Smith", "John", "Smith"],
    ["Smith, John", "John", "Smith"],
    ["Mary Ann  Lee", "Mary Ann", "Lee"],
    ["Cher", "Cher", ""],
  ])("%s", (full, first, last) => {
    expect(splitName(full)).toEqual({ first, last });
  });
});

describe("building the customers to add", () => {
  it("makes one customer per row, with the address put together from its parts", () => {
    const result = buildImport(
      "Name,Phone,Email,Address,City,State,Zip,Notes\nJohn Smith,631-555-0100,John@Example.com,12 Main St,Lake Ronkonkoma,ny,11779,Gate code 1234",
    );
    expect(result.hasHeader).toBe(true);
    expect(result.rows).toEqual([
      {
        line: 2,
        first_name: "John",
        last_name: "Smith",
        phone: "631-555-0100",
        email: "john@example.com",
        property_address: "12 Main St, Lake Ronkonkoma, NY 11779",
        service_notes: "Gate code 1234",
      },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it("leaves out empty rows and rows with no way to reach anyone, and says why", () => {
    const result = buildImport("Name\tPhone\tAddress\nJohn Smith\t631-555-0100\t12 Main St\n\n\t\t40 Oak Ave\n");
    expect(result.rows.map((r) => r.first_name)).toEqual(["John"]);
    expect(result.skipped).toEqual([{ line: 4, reason: "No name, phone or email" }]);
  });

  it("keeps a customer whose email doesn't look right, without the email", () => {
    const result = buildImport("Name,Email\nJohn Smith,john at example");
    expect(result.rows[0].email).toBe("");
    expect(result.rows[0].warning).toMatch(/left out/);
  });

  it("uses the columns the owner picked", () => {
    const result = buildImport("12 Main St,John Smith", { roles: ["address", "name"], hasHeader: false });
    expect(result.rows[0]).toMatchObject({ first_name: "John", last_name: "Smith", property_address: "12 Main St" });
  });

  it("can treat the first row as a customer, when the owner says it isn't column names", () => {
    const result = buildImport("Phone\n631-555-0100", { roles: ["phone"], hasHeader: false });
    expect(result.rows.map((r) => r.phone)).toEqual(["Phone", "631-555-0100"]);
  });

  it(`stops at ${MAX_IMPORT_ROWS} customers`, () => {
    const list = Array.from({ length: MAX_IMPORT_ROWS + 2 }, (_, i) => `Customer ${i},631-555-${String(i).padStart(4, "0")}`).join("\n");
    const result = buildImport(list);
    expect(result.rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(result.skipped).toHaveLength(2);
    expect(result.skipped[0].reason).toMatch(/limit/);
  });

  it("keeps long values within the customer's limits", () => {
    const result = buildImport(`Name,Notes\n${"A".repeat(150)},${"n".repeat(2500)}`);
    expect(result.rows[0].first_name).toHaveLength(100);
    expect(result.rows[0].service_notes).toHaveLength(2000);
  });
});

describe("reading a route sheet", () => {
  // The columns of a landscaper's own spreadsheet, some of them nothing to do with the app.
  const HEADER = "Name\tPhone\tAddress\tServices\tType\tDay of week\tPrice per visit\tPaid up?\tNotes\tReview asked?\tRoute\tStop #\tOld day";
  const sheet = (...rows: string[]) => buildImport([HEADER, ...rows].join("\n"));

  it("knows its columns, and leaves out the ones it has no use for", () => {
    expect(sheet().roles).toEqual([
      "name", "phone", "address", "service", "how_often", "day", "price", "skip", "notes", "skip", "skip", "skip", "skip",
    ]);
  });

  it("books the mowing on their day, and keeps the rest of what they get in the notes", () => {
    const [row] = sheet("Pat\t631-555-0100\t12 Main St, Lake Grove, NY 11755\tmowing, weeding, leaf cleanup\tRegular\tThu\t$40.00\tTRUE\tgate sticks\tTRUE\tNear shop\t3\tMon").rows;
    expect(row).toMatchObject({
      first_name: "Pat",
      property_address: "12 Main St, Lake Grove, NY 11755",
      service_notes: "gate sticks\nAlso: weeding, leaf cleanup",
      work: { service_name: "Mowing", price: 40, frequency: "weekly", day: "thursday" },
    });
    expect(row.notBooked).toBeUndefined();
  });

  it("adds everyone else without visits, says why, and never puts a price in the notes", () => {
    const rows = sheet(
      "Sam\t631-555-0101\t1 Elm St\tleaf cleanup, weeding\tOccasional\twhenever\t$350.00\t\t\t\t\t\t",
      "Lee\t631-555-0102\t2 Elm St\tmowing\tRegular\twhenever\t$40.00\t\t\t\t\t\t",
      "Kim\t631-555-0103\t3 Elm St\tmowing\tRegular\tMon\tundetermined\t\t\t\t\t\t",
      "Jo\t631-555-0104\t4 Elm St\tmowing\tRegular\tSun\t$40.00\t\t\t\t\t\t",
    ).rows;
    expect(rows.map((r) => [r.first_name, r.work, r.notBooked])).toEqual([
      ["Sam", undefined, "not a repeat customer"],
      ["Lee", undefined, "no set day"],
      ["Kim", undefined, "no price"],
      ["Jo", undefined, "Sunday can't be a regular day"],
    ]);
    expect(rows[0].service_notes).toBe("Services: Leaf cleanup, weeding");
    expect(rows.map((r) => r.service_notes).join()).not.toMatch(/350|40/);
  });

  it("books nothing when the list has no day column", () => {
    const [row] = buildImport("Name,Phone,Service,Price\nPat,631-555-0100,mowing,$40").rows;
    expect(row.work).toBeUndefined();
    expect(row.notBooked).toBeUndefined();
  });

  it("works out the day and price without column names, and calls the visit Mowing", () => {
    const result = buildImport("Pat Lane,631-555-0100,12 Main St,Thu,$40\nSam Cole,631-555-0101,1 Elm St,Mon,$50");
    expect(result.roles).toEqual(["name", "phone", "address", "day", "price"]);
    expect(result.rows.map((r) => r.work && workLabel(r.work))).toEqual(["Mowing every Thursday, $40", "Mowing every Monday, $50"]);
  });

  it.each([
    ["Thu", "thursday"], ["thurs", "thursday"], ["Thursdays", "thursday"], ["TUES", "tuesday"], ["Weds.", "wednesday"],
    ["Wednesday", "wednesday"], ["sat", "saturday"], ["Sunday", "sunday"], ["whenever", null], ["Mon/Thu", null], ["", null],
  ])("the day %j is %s", (text, day) => expect(parseDay(text)).toBe(day));

  it.each([
    ["$30.00", 30], ["30", 30], ["$45.50", 45.5], ["$1,250", 1250], ["40 per visit", 40], ["$40/cut", 40], ["undetermined", null], ["40-50", null], ["", null],
  ])("the price %j is %s", (text, price) => expect(parsePrice(text)).toBe(price));

  it.each([
    ["Regular", "weekly"], ["weekly", "weekly"], ["Every week", "weekly"], ["once a week", "weekly"], ["bi-weekly", "biweekly"], ["every other week", "biweekly"],
    ["every 2 weeks", "biweekly"], ["every 3 weeks", "triweekly"], ["Occasional", "none"], ["one time", "none"], ["Residential", null], ["", null],
  ])("%j means %s", (text, often) => expect(parseHowOften(text)).toBe(often));

  it("books the mowing out of a list of services, or else the first one", () => {
    expect(splitServices("weeding, mowing,leafs")).toEqual({ main: "Mowing", others: ["weeding", "leafs"] });
    expect(splitServices("hedge trimming; mulch")).toEqual({ main: "Hedge trimming", others: ["mulch"] });
    expect(splitServices("")).toEqual({ main: "", others: [] });
  });
});

describe("when imported visits start", () => {
  it("is on each customer's own day in the chosen week", () => {
    expect(firstVisitFor("monday", "2027-04-05", "2026-12-26")).toBe("2027-04-05");
    expect(firstVisitFor("thursday", "2027-04-05", "2026-12-26")).toBe("2027-04-08");
    // Any day of the week picks the same week.
    expect(firstVisitFor("monday", "2027-04-08", "2026-12-26")).toBe("2027-04-05");
  });
  it("is never before today", () => {
    expect(firstVisitFor("monday", "2027-05-05", "2027-05-05")).toBe("2027-05-10");
    expect(firstVisitFor("wednesday", "2027-05-05", "2027-05-05")).toBe("2027-05-05");
  });
  it("suggests next week in the season, and the first full week of April over the winter", () => {
    expect(suggestedFirstWeek("2027-05-05")).toBe("2027-05-10");
    expect(suggestedFirstWeek("2027-05-10")).toBe("2027-05-17");
    expect(suggestedFirstWeek("2026-12-26")).toBe("2027-04-05");
    expect(suggestedFirstWeek("2027-02-01")).toBe("2027-04-05");
    expect(suggestedFirstWeek("2026-11-20")).toBe("2027-04-05");
  });
});

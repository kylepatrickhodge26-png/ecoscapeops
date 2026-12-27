import { expect, test, type Browser, type Page } from "@playwright/test";

import { addDays, formatLongDate, formatShortDate, nextWeekdayOnOrAfter, todayInTimeZone } from "../../src/lib/dates";
import { addCustomer, bookService, PASSWORD, signUpBusiness, uniqueEmail } from "./helpers";

// The route screen and Plan my week, against the fake geocoder (see routes.spec.ts for where
// the addresses are: from the shop, the shortest loop goes through Near, Middle and Far).
const TIME_ZONE = "America/New_York";
test.use({ timezoneId: TIME_ZONE });
const today = () => todayInTimeZone(TIME_ZONE);
const NEAR = "1 Near St, Lake Ronkonkoma, NY";
const MIDDLE = "2 Middle St, Lake Ronkonkoma, NY";
const FAR = "3 Far St, Lake Ronkonkoma, NY";

async function setShop(page: Page) {
  await page.goto("/settings");
  await page.getByLabel("Shop address").fill("61 Clarendon Rd, Lake Ronkonkoma, NY");
  await page.getByRole("button", { name: "Save shop address" }).click();
  await expect(page.getByText("Shop address saved.")).toBeVisible();
}

const stops = (page: Page) => page.locator("[data-stop]");
const openStop = (page: Page) => page.locator("[data-stop]:has(details[open])");

test("the route screen: stops in order, Done opens the next, and arrows go to the days with work", async ({ page }) => {
  await signUpBusiness(page, "Route First Lawns");
  await setShop(page);
  const later = addDays(today(), 3);
  for (const [name, address] of [["Middle", MIDDLE], ["Near", NEAR]]) {
    const id = await addCustomer(page, { firstName: name, propertyAddress: address, phone: name === "Near" ? "631-555-0142" : "" });
    await bookService(page, { customerId: id, frequency: "One time", startDate: today() });
  }
  const far = await addCustomer(page, { firstName: "Far", propertyAddress: FAR });
  await bookService(page, { customerId: far, frequency: "One time", startDate: later });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  await expect(page.getByTestId("route-map")).toBeVisible();
  await expect(stops(page).locator("summary b")).toHaveText(["Near", "Middle"]);
  await expect(openStop(page)).toHaveCount(1);
  await expect(openStop(page)).toContainText("Near");
  await expect(openStop(page).getByRole("link", { name: "Directions" })).toHaveAttribute("href", /google\.com\/maps\/dir/);
  await expect(openStop(page).getByRole("link", { name: "Text", exact: true })).toHaveAttribute("href", "sms:+16315550142");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await openStop(page).getByRole("button", { name: "Done" }).click();
  await expect(openStop(page)).toContainText("Middle");
  await expect(stops(page).first().locator(".status-pill")).toHaveText("Completed");

  // The next day with work, skipping the empty ones. A day that hasn't come can't be done yet.
  await page.getByRole("link", { name: /^Later day/ }).click();
  await expect(page.getByRole("heading", { name: formatLongDate(later), level: 1 })).toBeVisible();
  await expect(stops(page).locator("summary b")).toHaveText(["Far"]);
  await expect(page.getByRole("button", { name: "Done" })).toHaveCount(0);

  // Move it: you land on its new day.
  const newDay = addDays(today(), 5);
  await page.getByRole("button", { name: "Move to another day" }).click();
  await page.getByLabel("Or pick a date").fill(newDay);
  await page.getByRole("button", { name: `Move to ${formatShortDate(newDay)}` }).click();
  await expect(page.getByTestId("moved-notice")).toContainText("Moved to");
  await expect(page.getByRole("heading", { name: formatLongDate(newDay), level: 1 })).toBeVisible();
  await expect(stops(page)).toHaveCount(1);
});

test("Plan my week evens out every-2-weeks customers, only when told to", async ({ page, browser }) => {
  await signUpBusiness(page, "Planner Lawns");
  await setShop(page);
  const monday = nextWeekdayOnOrAfter(addDays(today(), 2), 1);
  for (const [name, address] of [["Near", NEAR], ["Middle", MIDDLE]]) {
    const id = await addCustomer(page, { firstName: name, propertyAddress: address });
    await bookService(page, { customerId: id, frequency: "Every 2 weeks", startDate: monday });
  }
  await page.goto(`/dashboard?day=${monday}`);
  await expect(stops(page)).toHaveCount(2);

  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 idea for a better week" })).toBeVisible();
  await expect(page.locator(`[data-plan-day="${monday}"]`)).toContainText("2 stops");
  const idea = page.locator("[data-idea]");
  await expect(idea).toContainText("start a week later");
  await idea.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByText("Moved 1 customer")).toBeVisible();
  await expect(page.getByText("Your week looks good.")).toBeVisible();
  await expect(page.locator(`[data-plan-day="${monday}"]`)).toContainText("1 stop");
  await page.goto(`/dashboard?day=${addDays(monday, 7)}`);
  await expect(stops(page)).toHaveCount(1);

  const other = await (await browser.newContext({ timezoneId: TIME_ZONE })).newPage();
  await signUpBusiness(other, "Other Planner");
  await other.goto(`/plan?week=${monday}`);
  await expect(other.getByText("Nothing booked this week.")).toBeVisible();
  await other.goto(`/dashboard?day=${monday}`);
  await expect(stops(other)).toHaveCount(0);
});

async function joinCrew(browser: Browser, inviteUrl: string) {
  const page = await (await browser.newContext({ timezoneId: TIME_ZONE })).newPage();
  await page.goto(inviteUrl);
  await page.getByLabel("Email").fill(uniqueEmail("crew"));
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create login and join" }).click();
  await expect(page).toHaveURL(/\/my-jobs$/);
  return page;
}

test("crew get their own stops with directions and Done, and no price, phone, move or plan", async ({ page, browser }) => {
  await signUpBusiness(page, "Crew Route Lawns");
  const id = await addCustomer(page, { firstName: "Near", propertyAddress: NEAR, phone: "631-555-0177" });
  await page.goto("/crew");
  await page.getByLabel("Name", { exact: true }).fill("Maria");
  await page.getByRole("button", { name: "Add and get invite link" }).click();
  const link = await page.getByLabel("Invite link for Maria").inputValue();
  await page.goto(`/schedule/new?customer=${id}`);
  await page.getByLabel("Service", { exact: true }).fill("Mowing");
  await page.getByLabel("Price ($)").fill("65");
  await page.getByLabel("One-time job").check();
  await page.getByLabel(/First visit|Visit date/).fill(today());
  await page.getByLabel("Assign to").selectOption({ label: "Maria" });
  await page.getByRole("button", { name: /^Book/ }).click();
  await expect(page.getByText(/booked for/)).toBeVisible();

  const maria = await joinCrew(browser, link);
  await maria.goto("/");
  await expect(stops(maria)).toHaveCount(1);
  await expect(maria.locator("main")).not.toContainText("$");
  for (const name of ["Call", "Text"]) await expect(maria.getByRole("link", { name, exact: true })).toHaveCount(0);
  await expect(maria.getByRole("button", { name: "Move to another day" })).toHaveCount(0);
  await expect(maria.getByRole("link", { name: "Directions" })).toBeVisible();
  await maria.getByRole("button", { name: "Done" }).click();
  await expect(stops(maria).first().locator(".status-pill")).toHaveText("Completed");
  await maria.goto("/plan");
  await expect(maria).toHaveURL(/\/my-jobs$/);

  // The owner sees it done.
  await page.goto("/dashboard");
  await expect(stops(page).first().locator(".status-pill")).toHaveText("Completed");
});

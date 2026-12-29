import { test, expect, type Page } from "@playwright/test";

test("shows Google setup status without allowing unconfigured sign-in", async ({
  page,
}, testInfo) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: /Church Communications/ }),
  ).toBeVisible();
  await expect(
    page.getByText("Google setup pending", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-login.png`,
    fullPage: true,
  });
  await page.getByRole("link", { name: "Local workspace" }).click();
  await expect(page.locator(".email-body")).toContainText("Dear Grace");
});

async function navigate(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) await menu.click();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true })
    .click();
}

test("compose, preview, save and reload a draft without sending", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Messages", exact: false }),
  ).toBeVisible();
  await expect(page.locator(".email-body")).toContainText("Dear Grace");
  await page.getByLabel("Preview as member").selectOption("sample-4");
  await expect(page.locator(".email-body")).toContainText("Dear church family");
  await page.getByLabel("Preview as member").selectOption("sample-1");
  await expect(page.locator(".email-body")).toContainText("Dear Grace");
  const cover = page.getByAltText(
    "Sunlit stained-glass windows inside a church",
  );
  await expect(cover).toBeVisible();
  expect(
    await cover.evaluate(
      (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-compose.png`,
    fullPage: true,
  });
  const original = await page.getByLabel("Subject line").inputValue();
  await page.getByLabel("Subject line").fill("Hello ");
  await page.getByRole("button", { name: "Insert merge tag" }).click();
  await page
    .locator(".token-picker")
    .getByRole("button", { name: /^First name/ })
    .click();
  await expect(page.getByLabel("Subject line")).toHaveValue(
    "Hello {{member.first_name}}",
  );
  await page
    .getByLabel("Subject line")
    .fill("Hello {{member.first_name}} | {{church.name}}");
  await expect(page.locator(".mail-envelope > p")).toContainText("Hello Grace");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Draft saved" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Subject line")).toHaveValue(
    "Hello {{member.first_name}} | {{church.name}}",
  );
  await page.getByLabel("Subject line").fill(original);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByRole("button", { name: "Review email" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Merge-tag checks passed",
  );
  await expect(page.getByRole("dialog")).toContainText("No email will be sent");
  await page.getByRole("button", { name: "Close dialog" }).click();
  expect(errors).toEqual([]);
});

test("edit shared values and validate a directory import", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(page.locator(".email-body")).toContainText("Dear Grace");
  await navigate(page, "Merge tags");
  await page
    .getByRole("button", { name: "New merge tag", exact: true })
    .click();
  await page.getByLabel("Label", { exact: true }).fill("Duplicate tag");
  await page.getByLabel("Token key", { exact: true }).fill("church.name");
  await page
    .getByRole("button", { name: "Save merge tag", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "already exists",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: /Sunday service/ }).click();
  const original = await page.getByLabel("Value", { exact: true }).inputValue();
  await page.getByLabel("Value", { exact: true }).fill("Sunday at 11:30 AM");
  await page
    .getByRole("button", { name: "Save merge tag", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await navigate(page, "Messages");
  await expect(page.locator(".email-body")).toContainText("Sunday at 11:30 AM");
  await navigate(page, "Merge tags");
  await page.getByRole("button", { name: /Sunday service/ }).click();
  await page.getByLabel("Value", { exact: true }).fill(original);
  await page
    .getByRole("button", { name: "Save merge tag", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await navigate(page, "Congregation");
  const heading = await page.locator(".page-heading h1").boundingBox();
  const actions = await page.locator(".heading-actions").boundingBox();
  expect(
    Boolean(
      heading &&
      actions &&
      (heading.x + heading.width <= actions.x ||
        heading.y + heading.height <= actions.y),
    ),
  ).toBe(true);
  await page.getByLabel("Search congregation").fill("Grace");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Import directory", exact: true })
    .click();
  await page
    .getByLabel("CSV content")
    .fill(
      "first_name,email,email_opt_in\nTest,test@example.org,yes\nNo Consent,inactive@example.org,\nBad,not-an-email,yes",
    );
  await page
    .getByRole("button", { name: "Preview import", exact: true })
    .click();
  await expect(page.locator(".import-results")).toContainText(
    "2 valid contacts",
  );
  await expect(page.locator(".import-results")).toContainText(
    "invalid email address",
  );
  await expect(
    page.getByRole("button", { name: "Confirm import", exact: true }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-import.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Close dialog" }).click();
});

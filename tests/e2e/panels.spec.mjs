import { expect, test } from "@playwright/test";

test.describe("MAC Portal Panels UI & Navigation Pipeline", () => {
  test("login and admin-login support tabs, password toggle, and clean copy", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/login.html");
    await expect(page.locator("body")).not.toContainText("15-min");
    await expect(page.locator("#signupFields")).toBeHidden();

    await expect(page.locator("#pass")).toHaveAttribute("type", "password");
    await page.click("#pwToggle");
    await expect(page.locator("#pass")).toHaveAttribute("type", "text");

    await page.click("#tabUp");
    await expect(page.locator("#signupFields")).toBeVisible();
    await expect(page.locator("#regName")).toHaveAttribute("required", "");

    await page.click("#switchLink");
    await expect(page.locator("#signupFields")).toBeHidden();

    await page.goto("/admin-login.html");
    await expect(page.getByRole("heading", { name: "Sign in as MAC Admin" })).toBeVisible();
    await page.click("#pwToggle");
    await expect(page.locator("#pass")).toHaveAttribute("type", "text");

    expect(errors).toEqual([]);
  });

  test("student panel renders dashboard, sidebar views, ambulance toggle, fines, and mobile drawer", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1360, height: 860 });
    await page.goto("/student.html");

    await expect(page.locator('[data-section="dashboard"]')).toBeVisible();
    for (const tab of ["book", "notifications", "records", "medicines", "emergency", "complaints", "fines", "ask"]) {
      await page.click(`.nav-item[data-tab="${tab}"]`);
      await expect(page.locator(`[data-section="${tab}"]`).first()).toBeVisible();
    }

    await page.click('.nav-item[data-tab="emergency"]');
    await expect(page.locator("#ambPatientWrap")).toBeHidden();
    await page.selectOption("#ambFor", "SOMEONE_ELSE");
    await expect(page.locator("#ambPatientWrap")).toBeVisible();

    await page.click(".main-header button:has-text('Emergency & Ambulance')");
    await expect(page.locator("#sharedModal")).toBeVisible();
    await page.click("#sharedModal button:has-text('Close')");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.click(".menu-btn");
    await expect(page.locator("#appSidebar")).toHaveClass(/open/);
    await page.click(".sidebar-close");
    await expect(page.locator("#appSidebar")).not.toHaveClass(/open/);

    expect(errors).toEqual([]);
  });

  test("doctor panel renders dashboard, sidebar views, and dark theme toggle", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/doctor.html");
    await expect(page.locator('[data-section="dashboard"]')).toBeVisible();

    for (const tab of ["queue", "patients", "requests", "medicines"]) {
      await page.click(`.nav-item[data-tab="${tab}"]`);
      await expect(page.locator(`[data-section="${tab}"]`).first()).toBeVisible();
    }

    await page.click("#themeBtn");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    expect(errors).toEqual([]);
  });

  test("admin panel renders dashboard, CSV doctor import, fines, and notification targeting", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/admin.html");
    await expect(page.locator('[data-section="dashboard"]')).toBeVisible();

    for (const tab of ["emergency", "approvals", "doctors", "medicines", "fines", "complaints", "notifications"]) {
      await page.click(`.nav-item[data-tab="${tab}"]`);
      await expect(page.locator(`[data-section="${tab}"]`).first()).toBeVisible();
    }

    await page.click('.nav-item[data-tab="doctors"]');
    await page.setInputFiles("#docCsvFile", {
      name: "doctors.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("name,email,password\nDr. Demo One,doctor.demo1@smvdu.ac.in,TempPass#2026\n"),
    });
    await expect(page.locator("#modalTitle")).toContainText("CSV Parsed (1 doctors)");
    await page.click("#sharedModal button:has-text('Close')");

    await page.click('.nav-item[data-tab="notifications"]');
    await expect(page.locator("#notifyTargetWrap")).toBeVisible();
    await page.check("#notifyAll");
    await expect(page.locator("#notifyTargetWrap")).toBeHidden();

    expect(errors).toEqual([]);
  });
});

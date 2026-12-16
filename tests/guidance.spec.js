const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const guidanceScript = fs.readFileSync(
    path.join(__dirname, "..", "JS", "guidance.js"),
    "utf8"
);

test("first-use guidance is shown once for each account and feature", async ({ page }) => {
    await page.goto("/privacy.html", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
        localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
            id: "tenant-guidance-test",
            accountType: "tenant"
        }));
    });
    await page.addScriptTag({ content: guidanceScript });
    await page.evaluate(() => {
        document.body.dataset.leaseaccomPage = "tenant-dashboard";
        document.dispatchEvent(new Event("DOMContentLoaded"));
    });

    await expect(page.locator(".leaseaccom-guidance")).toContainText("Welcome to LeaseAccom");
    await page.locator(".leaseaccom-guidance button").click();
    await expect(page.locator(".leaseaccom-guidance")).toHaveCount(0);

    const showAgain = await page.evaluate(() => window.LeaseAccomGuidance.showOnce(
        "tenant",
        "welcome",
        "Welcome again",
        "This should not be shown again."
    ));
    expect(showAgain).toBe(false);

    const firstFeatureUse = await page.evaluate(() => window.LeaseAccomGuidance.showOnce(
        "tenant",
        "request-viewing",
        "Request a viewing",
        "Choose a date and time."
    ));
    expect(firstFeatureUse).toBe(true);
    await page.locator(".leaseaccom-guidance button").click();
    await expect(page.locator(".leaseaccom-guidance")).toHaveCount(0);

    const repeatedFeatureUse = await page.evaluate(() => window.LeaseAccomGuidance.showOnce(
        "tenant",
        "request-viewing",
        "Request a viewing",
        "Choose a date and time."
    ));
    expect(repeatedFeatureUse).toBe(false);
});

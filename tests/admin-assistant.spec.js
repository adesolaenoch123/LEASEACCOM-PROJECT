const { test, expect } = require("@playwright/test");

test("admin assistant reports backend readiness and explains local connection failures", async ({ page }) => {
    await page.goto("/terms.html");
    await page.evaluate(() => {
        window.LeaseAccomApi = {
            health: async () => ({ ok: true }),
            request: async () => {
                throw new TypeError("Failed to fetch");
            }
        };
    });
    await page.addScriptTag({ url: "/admin/admin-assistant.js" });

    await expect(page.locator("#adminAiHint")).toContainText("Admin service connected");
    await page.locator("#adminAiToggle").click();
    await page.locator("#adminAiInput").fill("hello");
    await page.locator('#adminAiForm button[type="submit"]').click();

    await expect(page.locator("#adminAiMessages .assistant").last())
        .toContainText("local admin backend is unreachable");
    await expect(page.locator('#adminAiForm button[type="submit"]')).toBeEnabled();
});

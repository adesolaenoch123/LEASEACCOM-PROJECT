const { test, expect } = require("@playwright/test");

const unsafeTitle = '<img src=x onerror="window.__propertyXssExecuted = true">';

test("user-controlled property content is rendered as text on the homepage", async ({ page }) => {
    await page.route("https://cdn.jsdelivr.net/**", route => route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: ""
    }));
    await page.route("https://unpkg.com/**", route => route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: ""
    }));
    await page.addInitScript(title => {
        window.__propertyXssExecuted = false;
        window.__propertyPopupContents = [];
        localStorage.setItem("compareProperties", JSON.stringify(["1", "2"]));
        window.L = {
            map: () => ({ setView() { return this; } }),
            tileLayer: () => ({ addTo() {} }),
            marker: () => ({
                addTo() { return this; },
                bindPopup(content) {
                    window.__propertyPopupContents.push(content);
                    return this;
                }
            })
        };
        document.addEventListener("DOMContentLoaded", () => {
            window.properties[0].title = title;
            window.properties[0].location = title;
        }, { once: true });
    }, unsafeTitle);

    await page.goto("/");

    const firstListing = page.locator("#featuredProperties .property-card").first();
    await expect(firstListing.locator("h3")).toHaveText(unsafeTitle);
    await expect(firstListing.locator("h3 img")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() =>
        window.__propertyPopupContents.some(content => content.includes("&lt;img"))
    )).toBe(true);
    expect(await page.evaluate(() => window.__propertyXssExecuted)).toBe(false);

    await page.goto("/property-details.html?id=1");
    const propertyTitle = page.locator(".property-details-layout h1");
    await expect(propertyTitle).toHaveText(unsafeTitle);
    await expect(propertyTitle.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => window.__propertyXssExecuted)).toBe(false);

    await page.goto("/compare.html");
    const comparedTitle = page.locator("#comparePageTable .compare-row.compare-properties strong").first();
    await expect(comparedTitle).toHaveText(unsafeTitle);
    await expect(comparedTitle.locator("img")).toHaveCount(0);

    await page.goto("/owner-properties.html?ownerName=Yaba%20Stay%20Homes");
    const ownerListingTitle = page.locator("#ownerPropertyGrid h3").first();
    await expect(ownerListingTitle).toHaveText(unsafeTitle);
    await expect(ownerListingTitle.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => window.__propertyXssExecuted)).toBe(false);
});

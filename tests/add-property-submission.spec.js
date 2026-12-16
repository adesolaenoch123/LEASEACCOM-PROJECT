const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const addPropertyScript = fs.readFileSync(
    path.join(__dirname, "..", "JS", "add-property.js"),
    "utf8"
);
const ownerPropertiesScript = fs.readFileSync(
    path.join(__dirname, "..", "JS", "owner-cloud-properties.js"),
    "utf8"
);

test("property submission locks repeat submits and confirms pending review", async ({ page }) => {
    await page.goto("/privacy.html", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
        localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
            id: "owner-submit-lock",
            name: "Test Owner",
            accountType: "owner",
            verificationStatus: "verified"
        }));
        window.LeaseAccomPlans = {
            getPlanLimits: () => ({ maxPhotos: 10, maxVideos: 2 }),
            canAddUnit: () => ({ ok: true }),
            canAddUnitAsync: async () => ({ ok: true })
        };
        window.LeaseAccomOwnerShell = { pushNotif() {} };
        window.LeaseAccomCloud = {
            hasSb: () => true,
            uploadListingMedia: async () => ({ images: ["https://example.com/property.jpg"], videos: [] }),
            createProperty: async () => {
                window.__createCalls = (window.__createCalls || 0) + 1;
                await new Promise(resolve => { window.__releaseCreate = resolve; });
                return { ok: true, data: { id: "saved-property" } };
            },
            notify: async () => ({ ok: true })
        };
    });
    await page.setContent(`
        <form id="addPropertyForm">
            <section class="form-section"></section>
            <input id="propertyTitle" value="Test home">
            <select id="propertyType"><option value="House" selected>House</option></select>
            <select id="listingPurpose"><option value="Rent" selected>Rent</option></select>
            <select id="propertyState"><option value="Lagos" selected>Lagos</option></select>
            <input id="propertyCity" value="Lagos">
            <input id="propertyLocation" value="Lekki">
            <input id="propertyPrice" type="number" value="2500000">
            <select id="propertyPeriod"><option value="year" selected>Year</option></select>
            <input id="propertyBedrooms" value="2">
            <input id="propertyBathrooms" value="2">
            <input id="propertySize" value="120 sqm">
            <textarea id="propertyDescription">A bright and spacious home close to transport, shops and schools.</textarea>
            <input id="propertyImage" type="file" multiple>
            <div id="imagePreview"></div>
            <p id="propertyFormStatus"></p>
            <div class="form-submit"><button type="submit">Submit Property</button></div>
        </form>
    `);
    await page.addScriptTag({ content: addPropertyScript });
    await page.evaluate(() => document.dispatchEvent(new Event("DOMContentLoaded")));
    await page.locator("#propertyImage").setInputFiles([
        { name: "one.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64") },
        { name: "two.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64") },
        { name: "three.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64") }
    ]);
    await expect(page.locator(".leaseaccom-upload-thumb")).toHaveCount(3);

    await page.locator("#addPropertyForm").evaluate(form => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await expect.poll(() => page.evaluate(() => window.__createCalls || 0)).toBe(1);
    await expect(page.locator('.form-submit button[type="submit"]')).toBeDisabled();
    await page.locator("#addPropertyForm").evaluate(form => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(await page.evaluate(() => window.__createCalls)).toBe(1);

    await page.evaluate(() => window.__releaseCreate());
    await expect(page.locator("#propertySubmissionDialog")).toBeVisible();
    await expect(page.locator("#propertySubmissionDialog")).toContainText("pending review");
    await expect(page.locator("#propertySubmissionDialog")).toContainText("under 1 hour");
    await expect(page.locator("[data-close-submission]")).toHaveText("Cancel");
});

test("owner dashboard updates a pending listing and announces when it goes live", async ({ page }) => {
    await page.goto("/privacy.html", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
        localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
            id: "owner-live-test",
            accountType: "owner",
            verificationStatus: "verified"
        }));
        localStorage.setItem(
            "leaseaccom_owner_property_status_v1_owner-live-test",
            JSON.stringify({ "listing-1": "pending" })
        );
        window.__listingFetches = 0;
        window.__liveNoticeCount = 0;
        window.__notificationRefreshes = 0;
        window.LeaseAccomData = {
            hasSupabase: () => true,
            fetchOwnerProperties: async () => {
                window.__listingFetches += 1;
                const isLive = window.__listingFetches > 1;
                return [{
                    id: "listing-1",
                    title: "Test home",
                    location: "Lekki",
                    price: 2500000,
                    verificationStatus: isLive ? "approved" : "pending",
                    listingStatus: isLive ? "live" : "pending"
                }];
            }
        };
        window.LeaseAccomOwnerShell = {
            refreshNotifications: () => { window.__notificationRefreshes += 1; }
        };
        window.leaseaccomToast = () => { window.__liveNoticeCount += 1; };
    });
    await page.setContent(`
        <body class="owner-lounge-body" data-owner-page="dashboard">
            <span id="ownerListingCount"></span>
            <div id="ownerProperties"></div>
            <div id="emptyOwnerProperties"></div>
        </body>
    `);
    await page.addScriptTag({ content: ownerPropertiesScript });
    await page.evaluate(() => document.dispatchEvent(new Event("DOMContentLoaded")));
    await expect(page.locator(".owner-property-status")).toContainText("Pending");

    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(".owner-property-status")).toContainText("Live");
    expect(await page.evaluate(() => window.__liveNoticeCount)).toBe(1);
    expect(await page.evaluate(() => window.__notificationRefreshes)).toBe(1);
});

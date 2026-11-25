const { test, expect } = require("@playwright/test");

const publicListings = [
    {
        id: "map-approved-1",
        title: "Modern Flat",
        type: "Apartment",
        location: "Lekki Phase 1, Lagos",
        city: "Lagos",
        price: 2500000,
        period: "year",
        bedrooms: 2,
        latitude: 6.45,
        longitude: 3.45,
        listing_status: "live",
        verification_status: "approved",
        cover_image: "https://example.com/approved-home.jpg"
    },
    {
        id: "map-approved-2",
        title: "Garden Duplex",
        type: "Duplex",
        location: "Ikoyi, Lagos",
        city: "Lagos",
        price: 4200000,
        period: "year",
        bedrooms: 3,
        lat: 6.48,
        lng: 3.42,
        listing_status: "approved",
        verification_status: "approved",
        cover_image: "https://example.com/approved-duplex.jpg"
    },
    {
        id: "map-approved-no-coordinates",
        title: "Yaba Family House",
        type: "House",
        location: "Yaba, Lagos",
        price: 1800000,
        listing_status: "live",
        verification_status: "approved"
    },
    {
        id: "map-commercial",
        title: "Lekki Retail Shop",
        type: "Shop",
        purpose: "Commercial",
        location: "Lekki, Lagos",
        price: 3000000,
        listing_status: "live",
        verification_status: "approved"
    },
    {
        id: "map-pending",
        title: "Pending Home",
        type: "Apartment",
        location: "Yaba, Lagos",
        price: 1200000,
        listing_status: "pending",
        verification_status: "pending"
    },
    {
        id: "map-rejected",
        title: "Rejected Home",
        type: "Apartment",
        location: "Ikeja, Lagos",
        price: 1200000,
        listing_status: "rejected",
        verification_status: "rejected"
    }
];

const mockGoogleMaps = `
window.__mapMarkers = [];
window.__markerClickHandlers = [];
window.google = { maps: {
  Size: function (width, height) { this.width = width; this.height = height; },
  Point: function (x, y) { this.x = x; this.y = y; },
  SymbolPath: { CIRCLE: "circle" },
  Map: function () {
    window.__mapReady = true;
    this.fitBounds = function () {};
    this.setCenter = function () {};
    this.setZoom = function () {};
    this.panTo = function () {};
  },
  LatLng: function (lat, lng) { this.lat = lat; this.lng = lng; },
  LatLngBounds: function () { this.extend = function () {}; },
  Marker: function (options) {
    this.options = options;
    window.__mapMarkers.push(options);
    this.setMap = function () {};
    this.addListener = function (name, callback) { window.__markerClickHandlers.push(callback); };
  },
  Circle: function () { this.setMap = function () {}; },
  InfoWindow: function () {
    this.setContent = function (content) { window.__markerCard = content; };
    this.open = function () {};
    this.close = function () {};
  }
} };
window.initLeaseAccomGoogleMap();
`;

async function mockPublicProperties(page) {
    await page.route("**/rest/v1/properties**", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(publicListings)
    }));
}

test("nearby map shows approved pins, filters out hidden listings, and links to the real detail id", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        window.LEASEACCOM_GOOGLE_MAPS_KEY = "test-maps-key";
        Object.defineProperty(navigator, "geolocation", {
            configurable: true,
            value: {
                getCurrentPosition(success) {
                    success({ coords: { latitude: 6.52, longitude: 3.38, accuracy: 30 } });
                }
            }
        });
    });
    await mockPublicProperties(page);
    await page.route("https://maps.googleapis.com/maps/api/js**", route => route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: mockGoogleMaps
    }));
    await page.goto("/map.html");

    await expect(page.locator(".nearby-card")).toHaveCount(3);
    await expect(page.locator("#nearbyListings")).not.toContainText("Pending Home");
    await expect(page.locator("#nearbyListings")).not.toContainText("Rejected Home");
    await expect(page.locator("#nearbyListings")).not.toContainText("Retail Shop");
    await expect(page.locator(".la-bottom-nav a")).toHaveCount(5);
    await expect(page.locator(".la-bottom-nav a").nth(2)).toContainText("Map");
    await expect(page.locator(".la-bottom-nav a").nth(2)).toHaveClass(/is-active/);
    await expect.poll(() => page.evaluate(() => window.__mapReady)).toBe(true);
    await expect.poll(() => page.evaluate(() =>
        window.__mapMarkers.filter(marker => marker.title !== "Your location").length
    )).toBe(2);
    await expect.poll(() => page.evaluate(() => window.__mapMarkers.some(marker => marker.title === "Your location"))).toBe(true);

    await page.evaluate(() => window.__markerClickHandlers[0]());
    await expect.poll(() => page.evaluate(() => window.__markerCard.querySelector("a").getAttribute("href")))
        .toBe("property-details.html?id=map-approved-1");
    expect(await page.evaluate(() => window.__markerCard.querySelector("a").textContent)).toBe("View");
});

test("map page gives a setup message when no Google Maps key is configured", async ({ page }) => {
    await page.route("**/rest/v1/properties**", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(publicListings.slice(0, 2))
    }));
    await page.goto("/map.html");
    await expect(page.locator("#mapStatus")).toContainText("Google Maps API key is missing");
    await expect(page.locator(".nearby-card")).toHaveCount(2);
    await expect(page.locator(".la-bottom-nav a")).toHaveCount(5);
});

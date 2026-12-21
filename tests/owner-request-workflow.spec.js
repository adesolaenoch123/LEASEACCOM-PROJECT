import { expect, test } from "@playwright/test";

test("owner dashboard links directly to the property and tenant request pages", async ({ page }) => {
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session: { access_token: "owner-workflow-token" } }, error: null })
    } }) };`
  }));
  await page.addInitScript(() => {
    localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
      id: "owner-workflow-test",
      name: "Test Owner",
      accountType: "owner"
    }));
  });

  await page.goto("/owner-dashboard.html");

  const cards = page.locator(".owner-management-section .owner-request-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toHaveAttribute("href", "owner-listings.html");
  await expect(cards.nth(1)).toHaveAttribute("href", "owner-appearance.html");
  await expect(cards.nth(2)).toHaveAttribute("href", "owner-viewings.html");
  await expect(cards.nth(3)).toHaveAttribute("href", "owner-applications.html");
  await expect(page.locator("#ownerViewingRequests, #ownerRentalApplications")).toHaveCount(0);
  await expect(page.locator(".owner-management-section + #ownerPlan")).toHaveCount(1);
  await expect(cards.first()).toHaveCSS("border-radius", "20px");
  await expect(cards.first()).toHaveCSS("min-height", "164px");
  const cardPositions = await cards.evaluateAll(elements =>
    elements.map(element => {
      const { x, y } = element.getBoundingClientRect();
      return { x, y };
    })
  );
  expect(cardPositions[0].y).toBe(cardPositions[1].y);
  expect(cardPositions[0].x).toBeLessThan(cardPositions[1].x);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobilePositions = await cards.evaluateAll(elements =>
    elements.map(element => element.getBoundingClientRect().y)
  );
  expect(mobilePositions[1]).toBeGreaterThan(mobilePositions[0]);
});

test("owner dashboard opens dedicated listings and appearance pages", async ({ page }) => {
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session: { access_token: "owner-management-token" } }, error: null })
    } }) };`
  }));
  await page.addInitScript(() => {
    localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
      id: "owner-management-test",
      name: "Management Owner",
      accountType: "owner",
      plan: "business",
      subscriptionPlan: "business",
      properties: []
    }));
    localStorage.setItem("leaseaccom.guidance.v1.owner-management-test.owner.welcome", "true");
  });

  await page.goto("/owner-dashboard.html");
  await expect(page.locator("#ownerListingCount")).toHaveText("0");
  const listingsLink = page.locator(".owner-management-section a[href='owner-listings.html']");
  const appearanceLink = page.locator(".owner-management-section a[href='owner-appearance.html']");
  await expect(listingsLink).toHaveCount(1);
  await expect(appearanceLink).toHaveCount(1);
  await listingsLink.click();
  await expect(page).toHaveURL(/owner-listings\.html$/);
  await expect(page.locator(".owner-topbar-title h1")).toHaveText("My listings");
  await expect(page.locator("#emptyOwnerProperties")).toContainText("You haven't listed a property yet");
  await expect(page.locator(".owner-listings-count")).toHaveCSS("border-radius", "14px");

  await page.goto("/owner-appearance.html");
  await expect(page.locator(".owner-topbar-title h1")).toHaveText("Property page appearance");
  await expect(page.locator(".owner-management-preview-link")).toHaveAttribute("href", "owner-storefront.html");
  await expect(page.locator(".owner-store-layout")).toHaveCSS("grid-template-columns", /px.*px/);
  await page.locator("#ownerStoreNameInput").fill("Harbor Homes");
  await expect(page.locator("#liveOwnerName")).toHaveText("Harbor Homes");
  await page.setViewportSize({ width: 390, height: 844 });
  const appearanceColumns = await page.locator(".owner-store-layout").evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(" ").length
  );
  expect(appearanceColumns).toBe(1);
});

test("owner dashboard graphs recorded property views and lists recent view activity", async ({ page }) => {
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session: { access_token: "owner-analytics-token" } }, error: null })
    } }) };`
  }));
  await page.addInitScript(() => {
    const today = new Date().toISOString().slice(0, 10);
    localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
      id: "owner-analytics-test",
      name: "Analytics Owner",
      accountType: "owner",
      properties: []
    }));
    localStorage.setItem("leaseaccomProperties", JSON.stringify([{
      id: "analytics-property-1",
      ownerId: "owner-analytics-test",
      title: "Green View Apartments",
      views_count: 5
    }]));
    localStorage.setItem("leaseaccomPropertyViews", JSON.stringify({
      "analytics-property-1": {
        total: 5,
        byDay: { [today]: 2 },
        lastViewedAt: new Date().toISOString()
      }
    }));
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    localStorage.setItem("leaseaccomViewingRequests", JSON.stringify([{
      created_at: new Date().toISOString()
    }]));
    localStorage.setItem("leaseaccomRentalApplications", JSON.stringify([{
      created_at: yesterday.toISOString()
    }]));
  });

  await page.goto("/owner-dashboard.html");

  await expect(page.locator("#ownerTotalViews")).toHaveText("5");
  await expect(page.locator("#ownerEngagementChart svg")).toHaveCount(1);
  await expect(page.locator("#ownerEngagementChart .owner-chart-line[data-series='views']")).toHaveAttribute("d", /M .*L/);
  const today = new Date().toISOString().slice(0, 10);
  await expect(page.locator(`#ownerEngagementChart [data-day="${today}"]`)).toHaveAttribute("data-count", "2");
  await expect(page.locator("#ownerPerformanceChart svg")).toHaveCount(1);
  await expect(page.locator("#ownerPerformanceChart .owner-chart-line")).toHaveCount(3);
  await expect(page.locator(`#ownerPerformanceChart [data-series="viewings"][data-day="${today}"]`)).toHaveAttribute("data-count", "1");
  await expect(page.locator("#ownerPerformanceSummary")).toHaveText("2 requests");
  await expect(page.locator("#ownerRecentActivity")).toContainText("Green View Apartments");
  await expect(page.locator("#ownerRecentActivity")).toContainText("Property viewed");
  await expect(page.locator("#ownerManagementTitle")).toHaveCSS("color", "rgb(13, 117, 71)");
  await expect(page.locator("#ownerManagementTitle")).toHaveCSS("font-weight", "800");
  await expect(page.locator("#ownerManagementTitle")).toHaveCSS("text-decoration-line", "underline");
  await expect(page.locator(".owner-analytics-grid .owner-panel-head > span").first()).toHaveCSS("text-decoration-line", "underline");
});

test("viewing request message action opens the matching owner conversation", async ({ page }) => {
  let conversationRequest;
  const conversation = {
    id: "request-conversation-1",
    property_id: "property-viewing-1",
    property_title: "Viewing test property",
    owner_id: "owner-workflow-test",
    tenant_id: "tenant-workflow-test",
    tenant_name: "Viewing Tenant"
  };

  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session: { access_token: "owner-workflow-token" } }, error: null })
    } }) };`
  }));
  await page.route("http://127.0.0.1:8000/**", async route => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization,content-type"
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }

    const path = new URL(request.url()).pathname;
    if (path === "/viewing-requests") {
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({
          viewing_requests: [{
            id: "viewing-request-1",
            property_id: "property-viewing-1",
            status: "requested",
            preferred_date: "2026-11-01",
            preferred_time: "10:00 AM",
            tenant_name: "Viewing Tenant",
            tenant_email: "tenant@example.com",
            tenant_phone: "08012345678",
            tenant_city: "Lagos",
            tenant_state: "Lagos",
            property: { title: "Viewing test property", location: "Lekki" }
          }]
        })
      });
      return;
    }

    if (path === "/conversations/from-request") {
      conversationRequest = request.postDataJSON();
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ conversation })
      });
      return;
    }

    if (path === "/conversations") {
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ conversations: [conversation] })
      });
      return;
    }

    if (path.endsWith("/messages")) {
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ messages: [] })
      });
      return;
    }

    await route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ notifications: [] }) });
  });
  await page.addInitScript(() => {
    localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
      id: "owner-workflow-test",
      name: "Test Owner",
      accountType: "owner"
    }));
  });

  await page.goto("/owner-viewings.html");
  await expect(page.locator("#ownerViewingRequests")).toContainText("Viewing Tenant");
  await expect(page.locator("#ownerViewingRequests")).toContainText("Lagos");
  await expect(page.locator(".owner-request-page-intro")).toHaveCSS("border-radius", "20px");
  await expect(page.locator("#ownerViewingRequests .viewing-card")).toHaveCSS("border-left-width", "4px");
  await page.getByRole("button", { name: "Message tenant" }).click();

  await expect(page).toHaveURL(/owner-messages\.html\?conversation=request-conversation-1/);
  await expect(page.locator("#chatPersonName")).toHaveText("Viewing Tenant");
  expect(conversationRequest).toEqual({
    request_type: "viewing",
    request_id: "viewing-request-1"
  });
});

test("rental application message action opens the matching owner conversation", async ({ page }) => {
  let conversationRequest;
  const conversation = {
    id: "application-conversation-1",
    property_id: "property-application-1",
    property_title: "Application test property",
    owner_id: "owner-workflow-test",
    tenant_id: "tenant-application-test",
    tenant_name: "Application Tenant"
  };
  const application = {
    id: "rental-application-1",
    property_id: "property-application-1",
    property_title: "Application test property",
    owner_id: "owner-workflow-test",
    tenant_id: "tenant-application-test",
    applicant_name: "Application Tenant",
    applicant_email: "applicant@example.com",
    applicant_phone: "08087654321",
    move_in_date: "2026-12-01",
    message: "I would like to rent this property.",
    status: "submitted"
  };

  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session: { access_token: "owner-workflow-token" } }, error: null })
    } }) };`
  }));
  await page.route(/leaseaccom-cloud\.js/, route => route.fulfill({
    contentType: "application/javascript",
    body: `window.LeaseAccomCloud = {
      hasSb: () => false,
      listNotifications: async () => ({ ok: true, data: [] }),
      listMyApplications: async () => ({ ok: true, data: ${JSON.stringify([application])} })
    };`
  }));
  await page.route("http://127.0.0.1:8000/**", async route => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization,content-type"
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }

    const path = new URL(request.url()).pathname;
    if (path === "/conversations/from-request") {
      conversationRequest = request.postDataJSON();
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ conversation })
      });
      return;
    }
    if (path === "/conversations") {
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ conversations: [conversation] })
      });
      return;
    }
    if (path.endsWith("/messages")) {
      await route.fulfill({
        contentType: "application/json",
        headers,
        body: JSON.stringify({ messages: [] })
      });
      return;
    }
    await route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ notifications: [] }) });
  });
  await page.addInitScript(() => {
    localStorage.setItem("leaseaccomCurrentUser", JSON.stringify({
      id: "owner-workflow-test",
      name: "Test Owner",
      accountType: "owner"
    }));
  });

  await page.goto("/owner-applications.html");
  await expect(page.locator("#ownerRentalApplications")).toContainText("Application Tenant");
  await expect(page.locator("#ownerRentalApplications")).toContainText("applicant@example.com");
  await expect(page.locator(".owner-request-page-intro")).toHaveCSS("border-radius", "20px");
  await expect(page.locator("#ownerRentalApplications .viewing-card")).toHaveCSS("border-left-width", "4px");
  await page.getByRole("button", { name: "Message applicant" }).click();

  await expect(page).toHaveURL(/owner-messages\.html\?conversation=application-conversation-1/);
  await expect(page.locator("#chatPersonName")).toHaveText("Application Tenant");
  expect(conversationRequest).toEqual({
    request_type: "application",
    request_id: "rental-application-1"
  });
});

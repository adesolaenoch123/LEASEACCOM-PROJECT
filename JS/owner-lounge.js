(function () {
  let storeData = {};
  const tips = [
    {
      title: "Sharp property photos",
      text: "High-quality images usually attract more tenants in the marketplace."
    },
    {
      title: "Clear rent and fees",
      text: "List service charge and agency fee up front so applications stay serious."
    },
    {
      title: "Respond to viewings fast",
      text: "Owners who reply quickly convert more viewing requests into applications."
    }
  ];

  function loadstore() { return storeData; }

  function applystoreToUI(data) {
    const name = data.name || "";
    const tagline = data.tagline || "";
    const goal = data.goal || "";
    const banner = data.banner || data.banner_url || "";
    const logo = data.logo || data.logo_url || "";

    const nameInput = document.getElementById("ownerStoreNameInput");
    const taglineInput = document.getElementById("ownerStoreTaglineInput");
    const goalInput = document.getElementById("ownerStoreGoalInput");
    if (nameInput && !nameInput.value) nameInput.value = name;
    if (taglineInput && !taglineInput.value) taglineInput.value = tagline;
    if (goalInput && !goalInput.value) goalInput.value = goal;

    const liveName = document.getElementById("liveOwnerName");
    const liveTagline = document.getElementById("livestoreTagline");
    const liveGoal = document.getElementById("livestoreGoal");
    const liveBanner = document.getElementById("liveBannerText");
    const liveLogo = document.getElementById("liveLogoText");
    const bannerPreview = document.getElementById("ownerBannerPreview");
    const logoPreview = document.getElementById("ownerLogoPreview");
    const storeTitle = document.getElementById("ownerStoreTitle");

    if (liveName) liveName.textContent = nameInput?.value || name || "LeaseAccom Owner";
    if (liveTagline) liveTagline.textContent = taglineInput?.value || tagline || "Explore this store";
    if (liveGoal) liveGoal.textContent = goalInput?.value || goal || "List quality homes";
    if (storeTitle && (nameInput?.value || name)) storeTitle.textContent = nameInput?.value || name;

    if (banner) {
      if (liveBanner) {
        liveBanner.textContent = "";
        liveBanner.style.backgroundImage = `url("${banner}")`;
      }
      if (bannerPreview) {
        bannerPreview.style.backgroundImage = `url("${banner}")`;
        bannerPreview.style.backgroundSize = "cover";
        const span = bannerPreview.querySelector("span");
        if (span) span.style.display = "none";
      }
    }

    const displayName = nameInput?.value || name || "LeaseAccom";
    const initials = String(displayName)
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "LA";

    if (logo) {
      if (liveLogo) liveLogo.innerHTML = `<img src="${logo}" alt="Logo">`;
      if (logoPreview) logoPreview.innerHTML = `<img src="${logo}" alt="Logo">`;
    } else {
      if (liveLogo) liveLogo.textContent = initials;
      if (logoPreview) logoPreview.textContent = initials;
    }
  }

  function syncLiveFromInputs() {
    const data = loadstore();
    data.name = document.getElementById("ownerStoreNameInput")?.value || data.name || "";
    data.tagline = document.getElementById("ownerStoreTaglineInput")?.value || data.tagline || "";
    data.goal = document.getElementById("ownerStoreGoalInput")?.value || data.goal || "";
    applystoreToUI(data);
  }

  async function uploadStoreAsset(file, kind) {
    const cloud = window.LeaseAccomCloud;
    const userId = await cloud?.uid?.();
    if (!userId || !cloud?.uploadMedia) throw new Error("Sign in before uploading storefront images.");
    const path = `${userId}/storefront/${kind}-${Date.now()}-${file.name.replace(/[^a-z0-9.-]/gi, "-")}`;
    const result = await cloud.uploadMedia("property-media", path, file, file.type);
    if (!result?.ok) throw new Error(result?.error || "Image upload failed.");
    return result.publicUrl;
  }

  function setupSidebar() {
    const lounge = document.querySelector(".owner-lounge");
    const openBtn = document.getElementById("ownerMenuToggle");
    const closeBtn = document.getElementById("ownerSidebarHide");
    const overlay = document.getElementById("ownerSidebarOverlay");
    const open = () => lounge?.classList.add("sidebar-open");
    const close = () => lounge?.classList.remove("sidebar-open");
    openBtn?.addEventListener("click", open);
    closeBtn?.addEventListener("click", close);
    overlay?.addEventListener("click", close);
  }

  function setupTips() {
    const tip = tips[Math.floor(Math.random() * tips.length)];
    const title = document.getElementById("ownerTipTitle");
    const text = document.getElementById("ownerTipText");
    if (title) title.textContent = tip.title;
    if (text) text.textContent = tip.text;
  }

  function ensureFeaturedVideo() {
    if (document.querySelector(".owner-featured-video")) return;
    const host = document.querySelector("#ownerPlan");
    if (!host) return;
    const video = document.createElement("video");
    video.className = "owner-featured-video";
    video.src = "IMAGES/properties-hero.mp4";
    video.controls = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.setAttribute("aria-label", "Owner featured video");
    host.insertBefore(video, host.firstChild);
  }

  function setupstore() {
    const panel = document.getElementById("ownerStore");

    try {
      const rawUser = localStorage.getItem("leaseaccomCurrentUser") || localStorage.getItem("leasehubCurrentUser") || localStorage.getItem("currentUser");
      const user = rawUser ? JSON.parse(rawUser) : null;
      if (window.LeaseAccomPlans && user && typeof window.LeaseAccomPlans.grantFoundingPromo === "function") {
        window.LeaseAccomPlans.grantFoundingPromo(user);
        window.setTimeout(refreshOwnerPlanUI, 250);
      }
      if (!panel) return;
      if (window.LeaseAccomPlans && user && !window.LeaseAccomPlans.canAccessFeature("property_page_appearance", user)) {
        panel.classList.add("is-locked");
        const form = panel.querySelector(".owner-store-form");
        if (form) {
          const upgradeHref = document.getElementById("ownerPricingPlans") ? "#ownerPricingPlans" : "owner-plans.html";
          form.innerHTML = `
              <div class="owner-store-upgrade-card">
                <div class="owner-store-upgrade-icon"><i class="bx bx-lock-alt" aria-hidden="true"></i></div>
                <span class="owner-store-upgrade-label">PREMIUM FEATURE</span>
                <h3>Build a stronger property brand</h3>
                <p>Give tenants a clearer reason to trust your business with a branded banner, logo, tagline, and public owner page.</p>
                <ul>
                  <li><i class="bx bx-check" aria-hidden="true"></i> Custom property page identity</li>
                  <li><i class="bx bx-check" aria-hidden="true"></i> Branded banner and logo</li>
                  <li><i class="bx bx-check" aria-hidden="true"></i> Public owner profile for tenants</li>
                </ul>
                <a class="primary-btn owner-store-upgrade-btn" href="${upgradeHref}">View upgrade plans</a>
              </div>`;
        }
        return;
      }
    } catch (e) {}
    if (!panel) return;
    window.LeaseAccomCloud?.getOwnerStorefront?.().then((result) => {
      if (result?.ok) { storeData = result.data || {}; applystoreToUI(storeData); }
    });
    const data = loadstore();
    applystoreToUI(data);

    ["ownerStoreNameInput", "ownerStoreTaglineInput", "ownerStoreGoalInput"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", syncLiveFromInputs);
    });

    document.getElementById("ownerBannerBtn")?.addEventListener("click", () => {
      document.getElementById("ownerBannerInput")?.click();
    });
    document.getElementById("ownerLogoBtn")?.addEventListener("click", () => {
      document.getElementById("ownerLogoInput")?.click();
    });

    document.getElementById("ownerBannerInput")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const url = await uploadStoreAsset(file, "banner");
      const stored = loadstore();
      stored.banner = url;
      storeData = stored;
      applystoreToUI(stored);
    });

    document.getElementById("ownerLogoInput")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const url = await uploadStoreAsset(file, "logo");
      const stored = loadstore();
      stored.logo = url;
      storeData = stored;
      applystoreToUI(stored);
    });

    document.getElementById("ownerSaveStoreBtn")?.addEventListener("click", async () => {
      const stored = loadstore();
      stored.name = document.getElementById("ownerStoreNameInput")?.value?.trim() || "";
      stored.tagline = document.getElementById("ownerStoreTaglineInput")?.value?.trim() || "";
      stored.goal = document.getElementById("ownerStoreGoalInput")?.value?.trim() || "";
      const result = await window.LeaseAccomCloud?.saveOwnerStorefront?.(stored);
      if (!result?.ok) { alert(result?.error || "Could not save storefront to the cloud."); return; }
      storeData = result.data || stored;
      applystoreToUI(stored);
      alert("Store appearance saved to your account.");
    });

    document.getElementById("ownerManagePlanBtn")?.addEventListener("click", () => {
      document.getElementById("ownerPricingPlans")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.getElementById("ownerRefreshBtn")?.addEventListener("click", () => {
      window.location.reload();
    });
  }

  function syncCountsTostorefront() {
    const count = document.getElementById("ownerListingCount")?.textContent || "0";
    const chip = document.getElementById("liveProductChip");
    const label = document.getElementById("ownerStoreProductCount");
    if (chip) chip.textContent = `${count} properties`;
    if (label) label.textContent = `${count} properties`;
  }


  function getCurrentOwner() {
    try {
      const raw = localStorage.getItem("leaseaccomCurrentUser") || localStorage.getItem("leasehubCurrentUser") || localStorage.getItem("currentUser");
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function escapeVerificationText(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function setupVerificationPrompt(user, loadError) {
    const status = loadError
      ? "unavailable"
      : String((user && (user.verificationStatus || user.ownerVerificationStatus)) || "unverified").toLowerCase();
    const existing = document.getElementById("ownerVerifyBanner");
    if (status === "verified") {
      document.body.classList.remove("owner-needs-verify");
    } else {
      document.body.classList.add("owner-needs-verify");
    }

    let title = "Not verified";
    let text = "You must be verified by LeaseAccom before your listings can go Live on the marketplace. Complete verification to build trust with tenants.";
    let cta = "Get verified";
    if (status === "verified") {
      title = "Owner verified";
      text = "Your owner account is verified. Individual properties still need listing approval before they appear publicly.";
      cta = "Add a property";
    }
    if (status === "unavailable") {
      title = "Verification status unavailable";
      text = loadError || "Your current verification status could not be confirmed. Property listing remains blocked until it can be refreshed.";
      cta = "Check verification status";
    }
    if (status === "pending") {
      title = "Verification under review";
      text = "We received your details. Your listings stay Pending until LeaseAccom approves your account. You will be able to go Live after approval.";
      cta = "View verification status";
    } else if (status === "rejected") {
      title = "Verification rejected";
      text = (user && user.verificationNote) || "Please correct your documents and resubmit.";
      cta = "Review and resubmit";
    }

    const html = `
      <div class="owner-verify-banner" id="ownerVerifyBanner" role="status">
        <div class="owner-verify-banner-inner">
          <div class="owner-verify-banner-icon"><i class="bx bx-badge-check"></i></div>
          <div class="owner-verify-banner-copy">
            <strong>${escapeVerificationText(title)}</strong>
            <p>${escapeVerificationText(text)}</p>
          </div>
          <a href="${status === "verified" ? "add-property.html" : "owner-verification.html"}" class="primary-btn owner-verify-cta">${escapeVerificationText(cta)}</a>
          <button type="button" class="owner-verify-dismiss" id="ownerVerifyDismiss" aria-label="Dismiss for now">×</button>
        </div>
      </div>`;

    if (existing) {
      existing.outerHTML = html;
    } else {
      const main = document.querySelector(".owner-content") || document.querySelector(".owner-main");
      if (main) main.insertAdjacentHTML("afterbegin", html);
      else document.body.insertAdjacentHTML("afterbegin", html);
    }

    document.getElementById("ownerVerifyDismiss")?.addEventListener("click", () => {
      document.getElementById("ownerVerifyBanner")?.classList.add("is-dismissed");
      try { sessionStorage.setItem("leaseaccom_verify_banner_dismissed", "1"); } catch (e) {}
    });
    try {
      if (sessionStorage.getItem("leaseaccom_verify_banner_dismissed") === "1") {
        document.getElementById("ownerVerifyBanner")?.classList.add("is-dismissed");
      }
    } catch (e) {}
  }

  async function refreshOwnerVerificationStatus() {
    const cloud = window.LeaseAccomCloud;
    if (!cloud || typeof cloud.getMyOwnerVerification !== "function") {
      setupVerificationPrompt(getCurrentOwner(), "Cloud verification status is unavailable.");
      return;
    }
    try {
      const result = await cloud.getMyOwnerVerification();
      if (!result || !result.ok) {
        setupVerificationPrompt(getCurrentOwner(), (result && result.error) || "Could not load your verification status.");
        return;
      }
      const profile = result.profile || {};
      const current = Object.assign({}, getCurrentOwner() || {}, {
        id: profile.id,
        accountType: profile.account_type || "owner",
        verificationStatus: result.status,
        ownerVerificationStatus: result.status,
        verification_status: result.status,
        verified: result.status === "verified",
        verifiedAt: profile.verified_at || null,
        verified_at: profile.verified_at || null,
        verificationNote: (result.request && result.request.review_note) || ""
      });
      ["leaseaccomCurrentUser", "leasehubCurrentUser", "currentUser"].forEach((key) => {
        try { localStorage.setItem(key, JSON.stringify(current)); } catch (error) {}
      });
      try {
        const users = JSON.parse(localStorage.getItem("leaseaccomUsers") || "[]");
        if (Array.isArray(users)) {
          const index = users.findIndex((user) => String(user.id) === String(current.id));
          if (index >= 0) users[index] = Object.assign({}, users[index], current);
          localStorage.setItem("leaseaccomUsers", JSON.stringify(users));
        }
      } catch (error) {}
      setupVerificationPrompt(current);
    } catch (error) {
      console.error("Could not refresh owner verification status:", error);
      setupVerificationPrompt(getCurrentOwner(), error.message || "Could not load your verification status.");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.body.classList.contains("owner-lounge-body")) return;
    setupSidebar();
    setupTips();
    ensureFeaturedVideo();
    setupstore();
    setupVerificationPrompt(getCurrentOwner(), "Checking your current verification status…");
    refreshOwnerVerificationStatus();
    // Wait a tick for app.js owner dashboard render
    window.setTimeout(syncCountsTostorefront, 200);
    window.setTimeout(syncCountsTostorefront, 800);
  });
})();


function renderOwnerLineChart(container, days, series, emptyMessage, options) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const width = 640;
  const height = 220;
  const margin = { top: 14, right: 16, bottom: 36, left: 44 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const chartOptions = options || {};

  container.replaceChildren();
  container.classList.remove("is-empty");
  if (!days.length || !series.length) {
    container.classList.add("is-empty");
    const empty = document.createElement("p");
    empty.className = "owner-chart-empty";
    empty.textContent = emptyMessage;
    container.appendChild(empty);
    return;
  }

  const plottedValues = series.reduce((values, item) => {
    return values.concat(item.plotValues || item.values);
  }, []);
  const maximum = Math.max(1, ...plottedValues);
  const tickStep = Math.max(1, Math.ceil(maximum / 4));
  const axisMaximum = tickStep * 4;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", chartOptions.label || "Activity trend");
  svg.setAttribute("preserveAspectRatio", "none");

  const title = document.createElementNS(SVG_NS, "title");
  title.textContent = chartOptions.label || "Activity trend";
  svg.appendChild(title);

  for (let tick = 0; tick <= 4; tick += 1) {
    const value = axisMaximum - tick * tickStep;
    const y = margin.top + (plotHeight * tick) / 4;
    const grid = document.createElementNS(SVG_NS, "line");
    grid.setAttribute("x1", String(margin.left));
    grid.setAttribute("x2", String(width - margin.right));
    grid.setAttribute("y1", String(y));
    grid.setAttribute("y2", String(y));
    grid.setAttribute("class", "owner-chart-gridline");
    svg.appendChild(grid);

    const label = document.createElementNS(SVG_NS, "text");
    label.setAttribute("x", String(margin.left - 10));
    label.setAttribute("y", String(y + 4));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("class", "owner-chart-axis-label");
    label.textContent = String(value);
    svg.appendChild(label);
  }

  days.forEach((day, index) => {
    const x = margin.left + (plotWidth * index) / Math.max(1, days.length - 1);
    const date = new Date(`${day}T12:00:00`);
    const label = document.createElementNS(SVG_NS, "text");
    label.setAttribute("x", String(x));
    label.setAttribute("y", String(height - 9));
    label.setAttribute("class", "owner-chart-date-label");
    label.textContent = date.toLocaleDateString(undefined, { weekday: "short" });
    svg.appendChild(label);
  });

  series.forEach((item) => {
    const values = item.plotValues || item.values;
    const points = values.map((value, index) => ({
      x: margin.left + (plotWidth * index) / Math.max(1, values.length - 1),
      y: margin.top + plotHeight - (Math.max(0, value) / axisMaximum) * plotHeight
    }));
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("class", "owner-chart-line");
    path.setAttribute("data-series", item.key);
    path.setAttribute("stroke", item.color);
    path.setAttribute("d", points.map((point, index) =>
      `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`
    ).join(" "));
    svg.appendChild(path);

    points.forEach((point, index) => {
      const circle = document.createElementNS(SVG_NS, "circle");
      const actualValue = item.values[index];
      const dateLabel = new Date(`${days[index]}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "long",
        month: "short",
        day: "numeric"
      });
      const pointLabel = `${dateLabel}: ${actualValue} ${item.unit || "activities"}`;
      circle.setAttribute("cx", String(point.x));
      circle.setAttribute("cy", String(point.y));
      circle.setAttribute("r", "5");
      circle.setAttribute("fill", item.color);
      circle.setAttribute("class", "owner-chart-point");
      circle.setAttribute("data-day", days[index]);
      circle.setAttribute("data-count", String(actualValue));
      circle.setAttribute("data-series", item.key);
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("role", "graphics-symbol");
      circle.setAttribute("aria-label", `${item.label}, ${pointLabel}`);
      const pointTitle = document.createElementNS(SVG_NS, "title");
      pointTitle.textContent = `${item.label} · ${pointLabel}`;
      circle.appendChild(pointTitle);
      svg.appendChild(circle);
    });
  });

  container.setAttribute("role", "group");
  container.setAttribute("aria-label", chartOptions.label || "Activity trend");
  container.appendChild(svg);
}

async function renderOwnerViewsChart() {
  const chart = document.getElementById("ownerEngagementChart");
  const performanceChart = document.getElementById("ownerPerformanceChart");
  const activityList = document.getElementById("ownerRecentActivity");
  const totalElement = document.getElementById("ownerTotalViews");
  const viewsTrendTotal = document.getElementById("ownerViewsTrendTotal");
  const performanceSummary = document.getElementById("ownerPerformanceSummary");
  if (!chart) return;

  chart.textContent = "Loading property views…";
  if (performanceChart) performanceChart.textContent = "Loading performance…";
  if (activityList) activityList.textContent = "Loading recent activity…";

  let user = null;
  try {
    user = JSON.parse(
      localStorage.getItem("leaseaccomCurrentUser") ||
      localStorage.getItem("leasehubCurrentUser") ||
      localStorage.getItem("currentUser") ||
      "null"
    );
  } catch (error) {
    console.warn("Owner details could not be read for view analytics.", error);
  }
  const ownerId = user && user.id != null ? String(user.id) : "";
  const cloud = window.LeaseAccomCloud;
  const cutoff = new Date();
  cutoff.setUTCHours(0, 0, 0, 0);
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const since = cutoff.toISOString().slice(0, 10);
  let properties = [];
  let events = [];
  let viewingRequests = [];
  let applications = [];
  let localViews = {};
  let performanceLoadError = "";
  let isCloud = !!(cloud && typeof cloud.hasSb === "function" && cloud.hasSb());

  try {
    if (isCloud) {
      const propertiesResult = await cloud.listOwnerProperties(ownerId);
      if (!propertiesResult.ok) throw new Error(propertiesResult.error || "Owner listings could not be loaded.");
      properties = propertiesResult.data || [];
      const propertyIds = properties.map((property) => property.id).filter(Boolean);
      const [viewsResult, performanceResult] = await Promise.all([
        cloud.listOwnerPropertyViews(propertyIds, since),
        typeof cloud.listOwnerPerformanceEvents === "function"
          ? cloud.listOwnerPerformanceEvents(since)
          : Promise.resolve({ ok: false, error: "Performance analytics are unavailable." })
      ]);
      if (!viewsResult.ok) throw new Error(viewsResult.error || "Property view activity could not be loaded.");
      events = viewsResult.data || [];
      if (performanceResult && performanceResult.ok) {
        viewingRequests = (performanceResult.data && performanceResult.data.viewingRequests) || [];
        applications = (performanceResult.data && performanceResult.data.applications) || [];
      } else {
        performanceLoadError = (performanceResult && performanceResult.error) ||
          "Performance analytics could not be loaded.";
      }
    } else {
      const readArray = (key) => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || "[]");
          return Array.isArray(value) ? value : [];
        } catch (error) {
          console.warn("Saved owner listings could not be read for view analytics.", error);
          return [];
        }
      };
      const cachedProperties = readArray("leaseaccomProperties")
        .concat(readArray("leasehubProperties"), readArray("currentProperties"));
      const ownedProperties = cachedProperties.filter((property) =>
        ownerId && String(property.ownerId || property.owner_id || "") === ownerId
      );
      const userProperties = Array.isArray(user && user.properties) ? user.properties : [];
      const uniqueProperties = new Map();
      ownedProperties.concat(userProperties).forEach((property) => {
        if (property && property.id != null) uniqueProperties.set(String(property.id), property);
      });
      properties = Array.from(uniqueProperties.values());
      viewingRequests = readArray("leaseaccomViewingRequests");
      applications = readArray("leaseaccomRentalApplications");
      try {
        localViews = JSON.parse(localStorage.getItem("leaseaccomPropertyViews") || "{}") || {};
      } catch (error) {
        console.warn("Saved property view activity could not be read.", error);
      }
    }

    const propertyById = new Map(properties.map((property) => [String(property.id), property]));
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setUTCHours(0, 0, 0, 0);
      date.setUTCDate(date.getUTCDate() - i);
      days.push(date.toISOString().slice(0, 10));
    }
    const dailyTotals = Object.fromEntries(days.map((day) => [day, 0]));
    const dailyViewings = Object.fromEntries(days.map((day) => [day, 0]));
    const dailyApplications = Object.fromEntries(days.map((day) => [day, 0]));
    const countByCreatedDay = (records, totals) => {
      records.forEach((record) => {
        const createdAt = record.created_at || record.createdAt || record.submitted_at || record.submittedAt || "";
        const day = String(createdAt).slice(0, 10);
        if (Object.prototype.hasOwnProperty.call(totals, day)) totals[day] += 1;
      });
    };
    if (isCloud) {
      events.forEach((event) => {
        const day = String(event.viewed_on || event.created_at || "").slice(0, 10);
        if (Object.prototype.hasOwnProperty.call(dailyTotals, day)) dailyTotals[day] += 1;
      });
      countByCreatedDay(viewingRequests, dailyViewings);
      countByCreatedDay(applications, dailyApplications);
    } else {
      properties.forEach((property) => {
        const record = localViews[String(property.id)];
        if (record && record.byDay) {
          days.forEach((day) => {
            dailyTotals[day] += Number(record.byDay[day]) || 0;
          });
        }
      });
      events = properties.map((property) => {
        const record = localViews[String(property.id)] || {};
        return {
          property_id: property.id,
          created_at: record.lastViewedAt || "",
          viewed_on: record.lastViewedAt ? String(record.lastViewedAt).slice(0, 10) : ""
        };
      }).filter((event) => event.created_at);
      countByCreatedDay(viewingRequests, dailyViewings);
      countByCreatedDay(applications, dailyApplications);
    }

    const totalViews = properties.reduce((sum, property) => {
      const record = localViews[String(property.id)] || {};
      const propertyTotal = Number(property.views_count != null ? property.views_count : property.views) || 0;
      return sum + Math.max(propertyTotal, Number(record.total) || 0);
    }, 0);
    if (totalElement) totalElement.textContent = String(totalViews);

    if (!properties.length) {
      if (viewsTrendTotal) viewsTrendTotal.textContent = "0 views";
      if (performanceSummary) performanceSummary.textContent = "0 requests";
      renderOwnerLineChart(chart, [], [], "Add a listing to start recording property views.", {
        label: "Property views during the last 7 days"
      });
      if (performanceChart) {
        renderOwnerLineChart(performanceChart, [], [], "Add a listing to start tracking performance.", {
          label: "Tenant interest during the last 7 days"
        });
      }
    } else {
      renderOwnerLineChart(chart, days, [{
        key: "views",
        label: "Property views",
        unit: "views",
        color: "#0d7547",
        values: days.map((day) => dailyTotals[day])
      }], "", {
        label: "Property views during the last 7 days"
      });
      if (viewsTrendTotal) {
        const weeklyViews = days.reduce((sum, day) => sum + dailyTotals[day], 0);
        viewsTrendTotal.textContent = `${weeklyViews} ${weeklyViews === 1 ? "view" : "views"}`;
      }

      const viewingTotal = days.reduce((sum, day) => sum + dailyViewings[day], 0);
      const applicationTotal = days.reduce((sum, day) => sum + dailyApplications[day], 0);
      const requestTotal = viewingTotal + applicationTotal;
      if (performanceSummary) {
        performanceSummary.textContent = performanceLoadError
          ? "Unavailable"
          : `${requestTotal} ${requestTotal === 1 ? "request" : "requests"}`;
      }
      if (performanceChart && performanceLoadError) {
        performanceChart.classList.add("is-empty");
        performanceChart.textContent = `Performance data could not be loaded: ${performanceLoadError}`;
      } else if (performanceChart) {
        const viewPeak = Math.max(0, ...days.map((day) => dailyTotals[day]));
        const viewingPeak = Math.max(0, ...days.map((day) => dailyViewings[day]));
        const applicationPeak = Math.max(0, ...days.map((day) => dailyApplications[day]));
        const normalize = (totals, peak) => days.map((day) => peak ? (totals[day] / peak) * 100 : 0);
        renderOwnerLineChart(performanceChart, days, [
          {
            key: "views",
            label: "Views",
            unit: "views",
            color: "#0d7547",
            values: days.map((day) => dailyTotals[day]),
            plotValues: normalize(dailyTotals, viewPeak)
          },
          {
            key: "viewings",
            label: "Viewing requests",
            unit: "requests",
            color: "#e3962e",
            values: days.map((day) => dailyViewings[day]),
            plotValues: normalize(dailyViewings, viewingPeak)
          },
          {
            key: "applications",
            label: "Applications",
            unit: "applications",
            color: "#6574d8",
            values: days.map((day) => dailyApplications[day]),
            plotValues: normalize(dailyApplications, applicationPeak)
          }
        ], "", {
          label: "Property views, viewing requests, and applications during the last 7 days, scaled to each series' weekly peak"
        });
      }
    }

    if (activityList) {
      activityList.replaceChildren();
      const recent = events.slice().sort((left, right) =>
        String(right.created_at || right.viewed_on || "").localeCompare(String(left.created_at || left.viewed_on || ""))
      ).slice(0, 5);
      if (!recent.length) {
        const empty = document.createElement("div");
        empty.className = "owner-activity-empty";
        empty.textContent = properties.length ? "No property views recorded yet." : "Activity will appear here when someone views a listing.";
        activityList.appendChild(empty);
      } else {
        recent.forEach((event) => {
          const property = propertyById.get(String(event.property_id));
          const item = document.createElement("div");
          item.className = "owner-activity-item";
          const icon = document.createElement("i");
          icon.className = "bx bx-show";
          icon.setAttribute("aria-hidden", "true");
          const details = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = property && property.title ? property.title : "Your property";
          const meta = document.createElement("small");
          const timestamp = event.created_at || event.viewed_on;
          const time = timestamp ? new Date(timestamp).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: event.created_at ? "short" : undefined
          }) : "Recently";
          meta.textContent = `Property viewed · ${time}`;
          details.append(title, meta);
          item.append(icon, details);
          activityList.appendChild(item);
        });
      }
    }
  } catch (error) {
    console.error("Owner property view analytics could not be loaded.", error);
    chart.classList.add("is-empty");
    chart.textContent = "Property view analytics could not be loaded. Please refresh to try again.";
    if (viewsTrendTotal) viewsTrendTotal.textContent = "Unavailable";
    if (performanceChart) {
      performanceChart.classList.add("is-empty");
      performanceChart.textContent = "Performance analytics could not be loaded. Please refresh to try again.";
    }
    if (performanceSummary) performanceSummary.textContent = "Unavailable";
    if (activityList) activityList.textContent = "Recent activity could not be loaded.";
  }
}


/* ===== Subscription plan UI ===== */
function refreshOwnerPlanUI() {
  if (!window.LeaseAccomPlans) return;
  let user = null;
  try {
    user = JSON.parse(
      localStorage.getItem("leaseaccomCurrentUser") ||
        localStorage.getItem("leasehubCurrentUser") ||
        "null"
    );
  } catch (e) {}
  if (!user) return;
  window.LeaseAccomPlans.ensureUserPlan(user);
  const plan = window.LeaseAccomPlans.getCurrentPlan(user) || { name: "Free", id: "free", priceLabel: "Free", blurb: "", billing: "forever" };
  const limits = window.LeaseAccomPlans.getPlanLimits(user) || { maxListings: 1, maxUnits: 1 };
  const maxU = limits.maxListings != null ? limits.maxListings : (limits.maxUnits != null ? limits.maxUnits : 1);
  const used = window.LeaseAccomPlans.countOwnerUnits(user) || 0;
  const priceLabel = plan.priceLabel || (plan.monthly ? "₦" + Number(plan.monthly).toLocaleString("en-NG") : "Free");
  const blurb = plan.blurb || "List properties, receive viewings and applications.";

  const pill = document.getElementById("ownerPlanPill");
  if (pill) {
    pill.textContent = String(plan.name || "Free").toUpperCase();
    pill.dataset.plan = plan.id || "free";
    pill.title = used + "/" + maxU + " listings · " + priceLabel;
  }
  const currentPlanName = document.getElementById("ownerCurrentPlanName");
  if (currentPlanName) currentPlanName.textContent = plan.name || "Free";
  const currentPlanDescription = document.getElementById("ownerCurrentPlanDescription");
  if (currentPlanDescription) currentPlanDescription.textContent = blurb;

  let box = document.getElementById("ownerPlanSummary");
  const panel = document.querySelector(".owner-plan-card");
  if (panel && !box) {
    box = document.createElement("div");
    box.id = "ownerPlanSummary";
    box.className = "owner-plan-summary";
    panel.appendChild(box);
  }
  if (box) {
    const pct = maxU > 0 ? Math.min(100, (used / maxU) * 100) : 0;
    box.innerHTML =
      "<p><strong>" + (plan.name || "Free") + "</strong> · " + priceLabel +
      (plan.billing === "month" ? "/mo" : "") + "</p>" +
      '<p class="owner-muted">' + used + " / " + maxU + " listings used</p>" +
      '<p class="owner-muted">' + blurb + "</p>" +
      '<div class="owner-plan-meter"><span style="width:' + pct + '%"></span></div>';
  }

  // Gate premium / standard features
  document.querySelectorAll("[data-plan-feature]").forEach((el) => {
    const key = el.getAttribute("data-plan-feature");
    const ok = window.LeaseAccomPlans.canAccessFeature(key, user);
    el.classList.toggle("is-plan-locked", !ok);
    if (!ok) {
      el.setAttribute("aria-disabled", "true");
      if (!el.querySelector(".plan-lock-msg")) {
        const msg = document.createElement("div");
        msg.className = "plan-lock-msg";
        msg.innerHTML = `<span>🔒 ${key} needs a higher plan.</span> <a href="#ownerPricingPlans">Upgrade</a>`;
        el.appendChild(msg);
      }
    }
  });

  // Analytics / viewer tracking placeholders
  const analytics = document.getElementById("ownerAnalyticsPanel");
  if (analytics) {
    const level = limits.features.analytics;
    analytics.classList.toggle("is-plan-locked", level === "none");
    if (level === "none") {
      analytics.innerHTML = `<div class="plan-lock-msg"><p>Analytics unlock on <strong>Business</strong> and <strong>Enterprise</strong>.</p><a href="#ownerPricingPlans">Upgrade</a></div>`;
    }
  }

  const tracking = document.getElementById("ownerViewerTracking");
  if (tracking) {
    const ok = limits.features.viewerTracking;
    tracking.classList.toggle("is-plan-locked", !ok);
    if (!ok) {
      tracking.innerHTML = `<div class="plan-lock-msg"><p>Viewer tracking is an <strong>Enterprise</strong> feature.</p><a href="#ownerPricingPlans">Upgrade plan</a></div>`;
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  try { refreshOwnerPlanUI(); } catch (e) { console.warn(e); }
  renderOwnerViewsChart();
});

window.addEventListener("storage", (event) => {
  if (["leaseaccomCurrentUser", "leasehubCurrentUser", "currentUser"].includes(event.key)) {
    try { refreshOwnerPlanUI(); } catch (e) { console.warn(e); }
  }
});

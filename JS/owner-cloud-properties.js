(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getListingStatus(listing) {
    var verification = String(listing.verificationStatus || "").toLowerCase();
    var status = String(listing.listingStatus || "").toLowerCase();
    var availability = String(listing.availabilityStatus || listing.availability_status || "").toLowerCase();
    if (availability === "rented" || availability === "sold") return availability;
    if (verification === "rejected" || status === "rejected") return "rejected";
    if (verification === "approved" || ["approved", "live", "active"].indexOf(status) !== -1) return "live";
    return "pending";
  }

  function notifyListingLive(listing) {
    var message = (listing.title || "Your property") + " has been approved and is now visible to tenants.";
    if (typeof window.leaseaccomToast === "function") window.leaseaccomToast(message, "success");
    window.LeaseAccomOwnerShell?.refreshNotifications?.();
  }

  function updateListingCount(countElement, count) {
    var value = String(count);
    if (countElement) countElement.textContent = value;
    var storefrontCount = document.getElementById("ownerStoreProductCount");
    var previewCount = document.getElementById("liveProductChip");
    if (storefrontCount) storefrontCount.textContent = value + " properties";
    if (previewCount) previewCount.textContent = value + " properties";
  }

  var isLoading = false;

  async function loadOwnerProperties() {
    if (isLoading) return;
    var container = document.getElementById("ownerProperties");
    var count = document.getElementById("ownerListingCount");
    var empty = document.getElementById("emptyOwnerProperties");
    var user;

    if ((!container && !count) || !window.LeaseAccomData) return;

    try {
      user = JSON.parse(localStorage.getItem("leaseaccomCurrentUser") || "null");
    } catch (e) {
      return;
    }
    if (!user || !user.id) return;
    if (!window.LeaseAccomData.hasSupabase()) {
      updateListingCount(count, Array.isArray(user.properties) ? user.properties.length : 0);
      return;
    }

    isLoading = true;
    try {
      var listings = await window.LeaseAccomData.fetchOwnerProperties(user.id);
      if (!Array.isArray(listings)) return;

      var statusStorageKey = "leaseaccom_owner_property_status_v1_" + String(user.id);
      var previousStatuses = {};
      try {
        previousStatuses = JSON.parse(localStorage.getItem(statusStorageKey) || "{}") || {};
      } catch (error) {
        console.warn("Saved property statuses could not be read.", error);
      }
      var currentStatuses = {};
      listings.forEach(function (listing) {
        var id = String(listing.id);
        var status = getListingStatus(listing);
        currentStatuses[id] = status;
        if (previousStatuses[id] === "pending" && status === "live") {
          notifyListingLive(listing);
        }
      });
      try {
        localStorage.setItem(statusStorageKey, JSON.stringify(currentStatuses));
      } catch (error) {
        console.warn("Property status changes could not be saved for notifications.", error);
      }

      if (Array.isArray(window.properties)) {
        listings.forEach(function (listing) {
          var existingIndex = window.properties.findIndex(function (property) {
            return String(property.id) === String(listing.id);
          });
          if (existingIndex === -1) {
            window.properties.push(listing);
          } else {
            window.properties[existingIndex] = Object.assign({}, window.properties[existingIndex], listing);
          }
        });
      }

      updateListingCount(count, listings.length);
      if (!container) return;
      if (empty) empty.style.display = listings.length ? "none" : "block";
      container.innerHTML = listings.map(function (listing) {
        var status = getListingStatus(listing);
        var ownerVerified = String(user.ownerVerificationStatus || user.verificationStatus || "").toLowerCase() === "verified";
        var statusClass = status === "live" && ownerVerified
          ? "status-live"
          : status === "rented" || status === "sold"
            ? "status-unavailable"
          : status === "rejected"
            ? "status-rejected"
            : "status-pending";
        var statusText = status === "rented"
         ? "Rented"
         : status === "sold"
           ? "Sold"
         : status === "live" && ownerVerified
          ? "Live"
          : status === "rejected"
            ? "Rejected"
            : ownerVerified
              ? "Pending"
              : "Pending — verify account";
        var image = listing.image || (listing.images && listing.images[0]) || "IMAGES/leaseaccom-logo-full.png";

        return '<div class="owner-property-item">' +
          '<img class="owner-property-image" src="' + escapeHtml(image) + '" alt="' + escapeHtml(listing.title) + '">' +
          '<div class="owner-property-info">' +
          '<h3>' + escapeHtml(listing.title || "Property") + '</h3>' +
          '<p><i class="bx bx-map" aria-hidden="true"></i> ' + escapeHtml(listing.location || listing.city || "Nigeria") + '</p>' +
          '<div class="owner-property-price">₦' + new Intl.NumberFormat("en-NG").format(Number(listing.price) || 0) + ' / ' + escapeHtml(listing.period || "year") + '</div>' +
          '<div class="owner-property-actions"><button type="button" class="owner-small-btn" data-owner-property-id="' + escapeHtml(listing.id) + '">View</button>' +
          (status === "rented" || status === "sold"
            ? '<button type="button" class="owner-small-btn" data-owner-relist-id="' + escapeHtml(listing.id) + '">Relist</button>'
            : '') +
          '</div>' +
          '</div>' +
          '<div class="owner-property-status"><span class="status-badge ' + statusClass + '">' + escapeHtml(statusText) + '</span></div>' +
          '</div>';
      }).join("");

      container.querySelectorAll("[data-owner-property-id]").forEach(function (button) {
        button.addEventListener("click", function () {
          if (typeof window.openProperty === "function") {
            window.openProperty(button.getAttribute("data-owner-property-id"));
          }
        });
      });
      container.querySelectorAll("[data-owner-relist-id]").forEach(function (button) {
        button.addEventListener("click", async function () {
          if (!window.LeaseAccomApi || typeof window.LeaseAccomApi.request !== "function") {
            if (typeof window.leaseaccomToast === "function") window.leaseaccomToast("Relisting is not available right now.", "error");
            return;
          }
          button.disabled = true;
          try {
            await window.LeaseAccomApi.request(
              "/properties/" + encodeURIComponent(button.dataset.ownerRelistId) + "/relist",
              { method: "POST" }
            );
            if (typeof window.leaseaccomToast === "function") {
              window.leaseaccomToast("Relisting submitted. It will appear publicly again after review.", "success");
            }
            await loadOwnerProperties();
          } catch (error) {
            button.disabled = false;
            if (typeof window.leaseaccomToast === "function") {
              window.leaseaccomToast(error.message || "Could not relist this property.", "error");
            }
          }
        });
      });
    } catch (error) {
      console.warn("Owner properties could not be loaded from Supabase.", error);
    } finally {
      isLoading = false;
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    loadOwnerProperties();
    window.setInterval(loadOwnerProperties, 60000);
    window.addEventListener("focus", loadOwnerProperties);
  });
})();
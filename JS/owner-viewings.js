/**
 * LeaseAccom owner viewing requests
 * Owner viewing requests are loaded and updated in Supabase.
 */
document.addEventListener("DOMContentLoaded", async function () {
  const container = document.getElementById("ownerViewingRequests");
  if (!container) return;

  const countEl = document.getElementById("ownerViewingCount");
  const emptyEl = document.getElementById("emptyOwnerViewings");

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c];
    });
  }

  function normalize(record) {
    const status = window.LeaseAccomStatus
      ? window.LeaseAccomStatus.normalizeViewingStatus(record.status)
      : String(record.status || "requested").toLowerCase();
    return {
      id: String(record.id),
      propertyId: String(record.propertyId || record.property_id || ""),
      title: record.propertyTitle || record.property_title || record.title || (record.property && record.property.title) || "Property",
      location:
        record.propertyLocation ||
        record.property_location ||
        record.location ||
        (record.property && (record.property.location || record.property.city)) ||
        "",
      viewerName: record.viewerName || record.tenantName || record.tenant_name || record.tenant_full_name || "Tenant",
      tenantEmail: record.tenantEmail || record.tenant_email || "",
      tenantPhone: record.tenantPhone || record.tenant_phone || "",
      tenantLocation: [
        record.tenantCity || record.tenant_city || (record.tenant && record.tenant.city),
        record.tenantState || record.tenant_state || (record.tenant && record.tenant.state)
      ].filter(Boolean).join(", "),
      date: record.viewingDate || record.preferredDate || record.preferred_date || record.viewing_date || record.date,
      time: record.viewingTime || record.preferredTime || record.preferred_time || record.time || "",
      scheduledDate: record.scheduledDate || record.scheduled_date || "",
      scheduledTime: record.scheduledTime || record.scheduled_time || "",
      notes: record.notes || record.message || "",
      status: status,
      raw: record
    };
  }

  function render(records) {
    const list = (records || []).map(normalize);
    if (countEl) countEl.textContent = String(list.length);

    if (!list.length) {
      container.innerHTML = "";
      container.style.display = "none";
      if (emptyEl) emptyEl.style.display = "block";
      return;
    }

    container.style.display = "grid";
    if (emptyEl) emptyEl.style.display = "none";

    container.innerHTML = list
      .map(function (viewing) {
        const statusClass = ["accepted", "completed"].indexOf(viewing.status) !== -1
          ? "accepted"
          : ["declined", "cancelled"].indexOf(viewing.status) !== -1
            ? "declined"
            : "pending";
        const statusLabel = window.LeaseAccomStatus
          ? window.LeaseAccomStatus.viewingLabel(viewing.status)
          : viewing.status;
        const timeline = window.LeaseAccomStatus
          ? window.LeaseAccomStatus.timelineHtml("viewing", viewing.status)
          : "";
        let date = "Not specified";
        if (viewing.date) {
          const d = new Date(viewing.date);
          if (!isNaN(d.getTime())) {
            date = d.toLocaleDateString("en-NG", {
              weekday: "short",
              year: "numeric",
              month: "short",
              day: "numeric"
            });
          } else {
            date = String(viewing.date);
          }
        }
        const scheduleActions =
          ["requested", "pending"].indexOf(viewing.status) !== -1
            ? `<div class="viewing-request-actions">
            <button type="button" class="accept-viewing-btn primary-btn" data-viewing-status="accepted" data-viewing-id="${escapeHtml(viewing.id)}">Accept &amp; schedule</button>
            <button type="button" class="decline-viewing-btn secondary-btn" data-viewing-status="declined" data-viewing-id="${escapeHtml(viewing.id)}">Decline</button>
          </div>`
            : viewing.status === "accepted"
              ? `<div class="viewing-request-actions">
                  <button type="button" class="primary-btn" data-viewing-status="accepted" data-viewing-id="${escapeHtml(viewing.id)}">Update schedule</button>
                </div>`
              : "";
        const minimumDate = new Date().toISOString().slice(0, 10);
        const scheduledDate = viewing.scheduledDate ? String(viewing.scheduledDate).slice(0, 10) : "";
        const canSchedule = ["requested", "pending", "accepted"].indexOf(viewing.status) !== -1;

        return `<article class="viewing-card lh-status-card" data-viewing-id="${escapeHtml(viewing.id)}">
          <div class="viewing-card-top">
            <div>
              <span class="section-label">VIEWING REQUEST</span>
              <h3>${escapeHtml(viewing.title || viewing.propertyTitle || viewing.property_title || "Property viewing")}</h3>
            </div>
            <span class="status-badge ${statusClass}">${escapeHtml(statusLabel)}</span>
          </div>
          <div class="viewing-card-body">
            <p><strong>Tenant:</strong> ${escapeHtml(viewing.viewerName)}</p>
            ${viewing.tenantEmail ? `<p><strong>Email:</strong> ${escapeHtml(viewing.tenantEmail)}</p>` : ""}
            ${viewing.tenantPhone ? `<p><strong>Phone:</strong> ${escapeHtml(viewing.tenantPhone)}</p>` : ""}
            ${viewing.tenantLocation ? `<p><strong>Tenant location:</strong> ${escapeHtml(viewing.tenantLocation)}</p>` : ""}
            <p><strong>Preferred date:</strong> ${escapeHtml(date)}</p>
            ${viewing.time ? `<p><strong>Time:</strong> ${escapeHtml(viewing.time)}</p>` : ""}
            ${viewing.location ? `<p><strong>Location:</strong> ${escapeHtml(viewing.location)}</p>` : ""}
            ${viewing.notes ? `<p><strong>Note:</strong> ${escapeHtml(viewing.notes)}</p>` : ""}
          </div>
          ${canSchedule ? `<div class="viewing-schedule-fields">
            <label>Confirmed date
              <input type="date" class="viewing-scheduled-date" min="${minimumDate}" value="${escapeHtml(scheduledDate)}">
            </label>
            <label>Confirmed time
              <input type="time" class="viewing-scheduled-time" value="${escapeHtml(viewing.scheduledTime)}">
            </label>
          </div>` : ""}
          ${viewing.scheduledDate && viewing.scheduledTime
            ? `<p class="owner-muted"><strong>Confirmed:</strong> ${escapeHtml(viewing.scheduledDate)} at ${escapeHtml(viewing.scheduledTime)}</p>`
            : ""}
          ${timeline}
          ${scheduleActions}
          <div class="viewing-request-actions">
            <button type="button" class="secondary-btn message-applicant-btn" data-message-viewing="${escapeHtml(viewing.id)}">Message tenant</button>
          </div>
        </article>`;
      })
      .join("");

    container.querySelectorAll("[data-viewing-status]").forEach(function (button) {
      button.addEventListener("click", function () {
        updateStatus(button.dataset.viewingId, button.dataset.viewingStatus, button);
      });
    });
    container.querySelectorAll("[data-message-viewing]").forEach(function (button) {
      button.addEventListener("click", function () {
        messageTenant(button.dataset.messageViewing, button);
      });
    });
  }

  async function updateStatus(id, status, button) {
    if (button) button.disabled = true;
    const card = button && button.closest(".viewing-card");
    const payload = { status: status };
    if (status === "accepted") {
      const scheduledDate = card && card.querySelector(".viewing-scheduled-date")?.value;
      const scheduledTime = card && card.querySelector(".viewing-scheduled-time")?.value;
      if (!scheduledDate || !scheduledTime || scheduledDate < new Date().toISOString().slice(0, 10)) {
        if (button) button.disabled = false;
        if (typeof window.leaseaccomToast === "function") {
          window.leaseaccomToast("Choose a confirmed date and time today or later.");
        } else {
          window.alert("Choose a confirmed date and time today or later.");
        }
        return;
      }
      payload.scheduled_date = scheduledDate;
      payload.scheduled_time = scheduledTime;
    }

    let updatedRemotely = false;
    try {
      if (
        window.LeaseAccomApi &&
        window.LeaseAccomApi.isConfigured &&
        window.LeaseAccomApi.isConfigured() &&
        typeof window.LeaseAccomApi.request === "function"
      ) {
        const token = await window.LeaseAccomAuth?.getAccessToken?.();
        if (!token) throw new Error("Please log in again to continue.");
        const result = await window.LeaseAccomApi.request("/viewing-requests/" + encodeURIComponent(id), {
          method: "PATCH",
          body: payload
        });
        updatedRemotely = Boolean(result);
      } else if (typeof window.LeaseAccomCloud?.updateViewingDetails === "function") {
        const result = await window.LeaseAccomCloud.updateViewingDetails(id, payload);
        if (result?.ok) updatedRemotely = true;
        else throw new Error(result?.error || "Viewing request could not be updated.");
      }
    } catch (error) {
      console.warn("Viewing status API patch failed.", error);
      if (button) button.disabled = false;
      if (typeof window.leaseaccomToast === "function") {
        window.leaseaccomToast(error.message || "Could not update viewing status");
      } else {
        window.alert(error.message || "Could not update viewing status");
      }
      return;
    }

    if (!updatedRemotely) {
      if (button) button.disabled = false;
      const message = "Viewing request could not be updated.";
      if (typeof window.leaseaccomToast === "function") window.leaseaccomToast(message);
      else window.alert(message);
      return;
    }

    await loadAndRender();
  }

  async function messageTenant(id, button) {
    if (button) button.disabled = true;
    try {
      const conversation = await window.LeaseAccomChatApi?.createConversationFromRequest?.(
        "viewing",
        id
      );
      if (!conversation) throw new Error("Could not start this conversation. Please try again.");
      window.location.href = "owner-messages.html?conversation=" + encodeURIComponent(conversation.id);
    } catch (error) {
      console.error("Could not start a conversation from this viewing request.", error);
      if (button) button.disabled = false;
      if (typeof window.leaseaccomToast === "function") {
        window.leaseaccomToast(error.message || "Could not open messages");
      } else {
        window.alert(error.message || "Could not open messages");
      }
    }
  }

  async function loadAndRender() {
    let records = [];
    let apiLoaded = false;

    // The backend enriches each row with tenant profile details.
    if (
      window.LeaseAccomApi &&
      window.LeaseAccomApi.isConfigured &&
      window.LeaseAccomApi.isConfigured() &&
      window.LeaseAccomAuth &&
      typeof window.LeaseAccomAuth.getAccessToken === "function"
    ) {
      try {
        const token = await window.LeaseAccomAuth.getAccessToken();
        if (token) {
          const payload = await window.LeaseAccomApi.request("/viewing-requests");
          const apiList = payload.viewing_requests || payload.viewings || payload || [];
          records = Array.isArray(apiList) ? apiList : [];
          apiLoaded = true;
        }
      } catch (error) {
        console.warn("LeaseAccom: owner viewings API unavailable.", error);
      }
    }

    if (!apiLoaded) {
      try {
        if (window.LeaseAccomCloud && typeof window.LeaseAccomCloud.listMyViewings === "function") {
          const cloud = await window.LeaseAccomCloud.listMyViewings("owner");
          if (cloud && cloud.ok && Array.isArray(cloud.data)) {
            records = cloud.data;
            apiLoaded = true;
          }
        }
      } catch (error) {
        console.warn("LeaseAccom cloud viewings unavailable.", error);
      }
    }

    if (!apiLoaded) {
      const message = "Viewing requests could not be loaded. Check your connection and try again.";
      if (typeof window.leaseaccomToast === "function") window.leaseaccomToast(message);
      else console.error(message);
      render([]);
      return;
    }

    records.sort(function (a, b) {
      return (
        new Date(b.updatedAt || b.createdAt || b.created_at || 0) -
        new Date(a.updatedAt || a.createdAt || a.created_at || 0)
      );
    });

    render(records);
  }

  loadAndRender();
});

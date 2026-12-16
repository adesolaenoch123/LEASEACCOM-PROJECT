(function () {
  "use strict";

  function sb() {
    return window.leaseaccomSupabase || window.leasehubSupabase || null;
  }
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function money(n) {
    return "₦" + new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }).format(Number(n) || 0);
  }

  var state = {
    profile: null,
    users: [],
    userError: "",
    properties: [],
    propertyError: "",
    verifications: [],
    verificationError: "",
    viewings: [],
    viewingError: "",
    applications: [],
    applicationError: "",
    notifications: [],
    notificationError: "",
    conversations: [],
    conversationError: "",
    payments: [],
    subscriptions: [],
    reports: [],
    auditLogs: [],
    emailQueue: []
  };
  var propertyFilter = "";
  var verFilter = "pending";
  var selectedUserId = null;
  var selectedConversationId = null;
  var viewingFilter = "";
  var applicationFilter = "";

  function showLogin(msg) {
    var screen = document.getElementById("adminLoginScreen");
    var app = document.getElementById("adminApp");
    if (screen) screen.style.display = "grid";
    if (app) app.style.display = "none";
    var err = document.getElementById("adminLoginError");
    if (err) err.textContent = msg || "";
  }

  function showApp() {
    var screen = document.getElementById("adminLoginScreen");
    var app = document.getElementById("adminApp");
    if (screen) screen.style.display = "none";
    if (app) app.style.display = "block";
  }

  async function requireAdmin() {
    var client = sb();
    if (!client) {
      showLogin("Supabase not loaded. Check ../JS/supabase-client.js");
      return null;
    }
    var userRes;
    try {
      userRes = await client.auth.getUser();
    } catch (error) {
      showLogin("Could not verify the current Supabase session. Please try again.");
      console.error("Admin session check failed:", error);
      return null;
    }
    var user = userRes && userRes.data && userRes.data.user;
    if (!user) {
      showLogin("");
      return null;
    }
    var res;
    try {
      res = await client.from("profiles").select("*").eq("id", user.id).maybeSingle();
    } catch (error) {
      showLogin("Could not verify the admin profile. Please try again.");
      console.error("Admin profile check failed:", error);
      return null;
    }
    if (res.error) {
      showLogin(res.error.message);
      return null;
    }
    var profile = res.data;
    if (
      !profile ||
      String(profile.account_type).toLowerCase() !== "admin" ||
      String(profile.account_status || "active").toLowerCase() !== "active"
    ) {
      await client.auth.signOut();
      showLogin("This account is not an active admin.");
      return null;
    }
    state.profile = Object.assign({}, profile, { email: user.email });
    var name = profile.full_name || user.email || "Admin";
    var nameEl = document.getElementById("adminUserName");
    var side = document.getElementById("sidebarAdminLabel");
    if (nameEl) nameEl.textContent = name;
    if (side) side.textContent = name + " · Super Admin";
    showApp();
    return state.profile;
  }

  async function safeSelect(table, limit) {
    var client = sb();
    try {
      var res = await client.from(table).select("*").limit(limit || 500);
      if (res.error) {
        console.warn(table, res.error.message);
        return [];
      }
      return res.data || [];
    } catch (e) {
      return [];
    }
  }

  async function selectAllRows(table, orderColumn) {
    var client = sb();
    if (!client) return { data: [], error: "Supabase is unavailable." };
    var rows = [];
    var pageSize = 500;
    var offset = 0;
    try {
      while (true) {
        var res = await client.from(table)
          .select("*")
          .order(orderColumn, { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (res.error) return { data: rows, error: res.error.message };
        var page = res.data || [];
        rows = rows.concat(page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      return { data: rows, error: "" };
    } catch (error) {
      return { data: rows, error: error.message || ("Could not load " + table + ".") };
    }
  }

  async function loadAdminConversations() {
    var result = await selectAllRows("conversations", "last_message_at");
    state.conversations = result.data;
    state.conversationError = result.error;
    if (result.error) console.error("Admin conversations could not be loaded:", result.error);
  }

  async function loadAdminOwnerVerifications() {
    var cloud = window.LeaseAccomCloud;
    if (!cloud || typeof cloud.listOwnerVerifications !== "function") {
      return { data: [], error: "Owner verification data is unavailable." };
    }
    var result = await cloud.listOwnerVerifications("all");
    if (!result || !result.ok) {
      return { data: [], error: (result && result.error) || "Owner verification requests could not be loaded." };
    }
    return { data: result.data || [], error: "" };
  }

  async function loadOverviewData() {
    var packs = await Promise.all([
      selectAllRows("profiles", "created_at"),
      selectAllRows("properties", "created_at"),
      loadAdminOwnerVerifications(),
      selectAllRows("viewings", "created_at"),
      selectAllRows("applications", "created_at"),
      safeSelect("payments", 100),
      safeSelect("subscriptions", 100),
      safeSelect("reports", 200),
      safeSelect("audit_logs", 200),
      safeSelect("email_queue", 100),
      selectAllRows("notifications", "created_at"),
      loadAdminConversations()
    ]);
    state.users = packs[0].data;
    state.userError = packs[0].error;
    state.properties = packs[1].data;
    state.propertyError = packs[1].error;
    state.verifications = packs[2].data;
    state.verificationError = packs[2].error;
    state.viewings = packs[3].data;
    state.viewingError = packs[3].error;
    state.applications = packs[4].data;
    state.applicationError = packs[4].error;
    state.payments = packs[5];
    state.subscriptions = packs[6];
    state.reports = packs[7] || [];
    state.auditLogs = packs[8] || [];
    state.emailQueue = packs[9] || [];
    state.notifications = packs[10].data;
    state.notificationError = packs[10].error;
    renderOverview();
    renderViewings();
    renderApplications();
    renderNotifications();
    renderConversations();
    renderProperties();
    renderUsers();
    renderVerification();
    renderPayments();
    renderSettings();
    renderCms();
    renderAudit();
    renderEmailQueue();
    renderReports();
  }

  function goSection(id) {
    var link = document.querySelector('.admin-nav a[data-section="' + id + '"]');
    if (link) link.click();
    document.querySelectorAll("#mobileBottomNav [data-section]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-section") === id);
    });
  }

  function renderOverview() {
    var users = state.users;
    var props = state.properties;
    var pendingProps = props.filter(function (p) {
      return propertyStatus(p) === "pending";
    });
    var liveProps = props.filter(function (p) {
      return propertyStatus(p) === "approved";
    });
    var rejectedProps = props.filter(function (p) {
      return propertyStatus(p) === "rejected";
    });
    var pendingVer = state.verifications.filter(function (v) {
      return String(v.status || "").toLowerCase() === "pending";
    });
    var tenants = users.filter(function (u) { return u.account_type === "tenant"; }).length;
    var owners = users.filter(function (u) { return u.account_type === "owner"; }).length;
    var countViews = document.getElementById("overviewViewingCount");
    var countConversations = document.getElementById("overviewConversationCount");
    var countApplications = document.getElementById("overviewApplicationCount");
    var countNotifications = document.getElementById("overviewNotificationCount");
    var countReports = document.getElementById("overviewReportCount");
    if (countViews) countViews.textContent = String(state.viewings.length);
    if (countConversations) countConversations.textContent = String(state.conversations.length);
    if (countApplications) countApplications.textContent = String(state.applications.length);
    if (countNotifications) countNotifications.textContent = String(state.notifications.length);
    if (countReports) countReports.textContent = String(state.reports.length);

    var kpis = [
      { label: "Total users", value: state.userError ? "—" : users.length, icon: "bx-group" },
      { label: "Live listings", value: state.propertyError ? "—" : liveProps.length, icon: "bx-buildings" },
      { label: "Pending verifications", value: state.verificationError ? "—" : pendingVer.length, icon: "bx-shield-quarter" },
      { label: "Viewings", value: state.viewings.length, icon: "bx-calendar" },
      { label: "Applications", value: state.applications.length, icon: "bx-file" },
      { label: "Tenants", value: state.userError ? "—" : tenants, icon: "bx-user" },
      { label: "Owners", value: state.userError ? "—" : owners, icon: "bx-home" },
      { label: "Pending listings", value: state.propertyError ? "—" : pendingProps.length, icon: "bx-time" }
    ];
    var grid = document.getElementById("kpiGrid");
    if (grid) {
      grid.innerHTML = kpis.map(function (k) {
        return '<div class="kpi-card"><div class="kpi-icon"><i class="bx ' + k.icon +
          '"></i></div><div class="kpi-value">' + esc(k.value) +
          '</div><div class="kpi-label">' + esc(k.label) + "</div></div>";
      }).join("");
    }

    var chart = document.getElementById("chartTraffic");
    if (chart) {
      var vals = [
        Math.max(2, users.length), Math.max(2, props.length),
        Math.max(2, state.viewings.length + 1), Math.max(2, state.applications.length + 1),
        Math.max(2, pendingVer.length + 2), Math.max(2, liveProps.length + 1),
        Math.max(2, tenants + 1), Math.max(2, owners + 1),
        Math.max(2, props.length + users.length),
        Math.max(2, state.viewings.length + state.applications.length + 2)
      ];
      var max = Math.max.apply(null, vals) || 1;
      chart.innerHTML = vals.map(function (v) {
        return '<div class="traffic-bar" style="height:' + Math.round((v / max) * 100) + '%"></div>';
      }).join("");
    }

    var totalP = props.length || 1;
    var pipe = document.getElementById("propertyPipeline");
    if (pipe) {
      var stages = [
        { name: "Pending", n: state.propertyError ? "—" : pendingProps.length },
        { name: "Live", n: state.propertyError ? "—" : liveProps.length },
        { name: "Rejected", n: state.propertyError ? "—" : rejectedProps.length },
        { name: "All", n: state.propertyError ? "—" : props.length }
      ];
      pipe.innerHTML = stages.map(function (s) {
        var pct = state.propertyError ? 0 : s.name === "All" ? 100 : Math.round((s.n / totalP) * 100);
        return '<div class="pipeline-row"><span>' + esc(s.name) +
          '</span><div class="pipeline-track"><div class="pipeline-fill" style="width:' + pct +
          '%"></div></div><strong>' + esc(s.n) + "</strong></div>";
      }).join("");
      if (state.propertyError) {
        pipe.insertAdjacentHTML("afterbegin", '<p class="admin-data-error">Property counts unavailable: ' +
          esc(state.propertyError) + " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>");
      }
    }

    var alerts = document.getElementById("overviewAlerts");
    if (alerts) {
      var items = [];
      if (state.verificationError) {
        items.push({ level: "high", title: "Verification data unavailable", text: state.verificationError });
      }
      if (state.propertyError) {
        items.push({ level: "high", title: "Listing data unavailable", text: state.propertyError });
      }
      if (pendingVer.length) items.push({ level: "high", title: "Verification backlog", text: pendingVer.length + " waiting" });
      if (pendingProps.length) items.push({ level: "med", title: "Listings pending", text: pendingProps.length + " need approval" });
      if (!items.length) items.push({ level: "low", title: "All clear", text: "No critical alerts" });
      alerts.innerHTML = '<ul class="alert-list">' + items.map(function (a) {
        return '<li class="alert-item"><span class="alert-dot ' + a.level +
          '"></span><div><strong>' + esc(a.title) + "</strong><span>" + esc(a.text) + "</span></div></li>";
      }).join("") + "</ul>";
    }

    var pay = document.getElementById("overviewPayments");
    if (pay) {
      pay.innerHTML = state.payments.length
        ? "<p><strong>" + state.payments.length + "</strong> payment(s).</p>"
        : "<p style='color:var(--la-muted);font-size:13px'>No payments yet.</p>";
    }
    var subs = document.getElementById("overviewSubs");
    if (subs) {
      subs.innerHTML = state.subscriptions.length
        ? "<p><strong>" + state.subscriptions.length + "</strong> subscription(s).</p>"
        : "<p style='color:var(--la-muted);font-size:13px'>No subscriptions yet.</p>";
    }
  }

  function profileFor(id) {
    return (state.users || []).find(function (user) {
      return String(user.id) === String(id || "");
    }) || null;
  }

  function propertyFor(id) {
    return (state.properties || []).find(function (property) {
      return String(property.id) === String(id || "");
    }) || null;
  }

  function personLabel(id, fallback) {
    var person = profileFor(id);
    return person ? (person.full_name || person.email || fallback || "Unknown") : (fallback || "Unknown");
  }

  function dateLabel(value) {
    if (!value) return "—";
    var date = new Date(value);
    return isNaN(date.getTime()) ? String(value) : date.toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short"
    });
  }

  function renderViewings() {
    var query = String((document.getElementById("viewingSearch") || {}).value || "").trim().toLowerCase();
    var status = String((document.getElementById("viewingStatus") || {}).value || "").toLowerCase();
    var list = (state.viewings || []).filter(function (viewing) {
      var property = propertyFor(viewing.property_id);
      var tenant = personLabel(viewing.tenant_id, viewing.tenant_name || viewing.applicant_name);
      var owner = personLabel(viewing.owner_id, viewing.owner_name);
      if (status && String(viewing.status || "requested").toLowerCase() !== status) return false;
      var searchable = [
        viewing.id, viewing.status, viewing.message, viewing.notes,
        viewing.preferred_date, viewing.preferred_time,
        property && property.title, property && property.location, property && property.city,
        tenant, owner
      ].join(" ").toLowerCase();
      return !query || searchable.indexOf(query) !== -1;
    }).sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var meta = document.getElementById("viewingMeta");
    var box = document.getElementById("viewingsTable");
    if (meta) meta.textContent = "Showing " + list.length + " of " + (state.viewings || []).length + " viewing requests";
    if (!box) return;
    if (!list.length) {
      box.innerHTML = state.viewingError
        ? '<p class="admin-data-error">Viewing requests could not be fully loaded: ' + esc(state.viewingError) + "</p>"
        : '<p class="ov-adm-empty">' + (state.viewings.length ? "No viewing requests match these filters." : "No viewing requests have been recorded.") + "</p>";
      return;
    }
    box.innerHTML = (state.viewingError ? '<p class="admin-data-error">Some viewing requests could not be loaded: ' + esc(state.viewingError) + "</p>" : "") +
      '<table class="admin-table"><thead><tr><th>Requested</th><th>Property</th><th>Tenant</th><th>Owner</th><th>Preferred schedule</th><th>Status</th><th>Tenant message</th></tr></thead><tbody>' +
      list.map(function (viewing) {
        var property = propertyFor(viewing.property_id);
        var tenant = personLabel(viewing.tenant_id, viewing.tenant_name || viewing.applicant_name);
        var owner = personLabel(viewing.owner_id, viewing.owner_name);
        var status = String(viewing.status || "requested");
        var pill = status === "accepted" || status === "completed" ? "approved" :
          status === "declined" || status === "cancelled" ? "rejected" : "pending";
        var propertyName = property ? property.title : (viewing.property_title || "Property");
        var propertyLocation = property ? (property.location || property.city || "") : "";
        var detailHref = viewing.property_id
          ? '<a class="prop-link" href="../property-details.html?id=' + encodeURIComponent(viewing.property_id) + '" target="_blank" rel="noopener">' + esc(propertyName) + "</a>"
          : esc(propertyName);
        return "<tr><td>" + esc(dateLabel(viewing.created_at)) + "</td><td>" + detailHref +
          (propertyLocation ? "<small class='admin-cell-note'>" + esc(propertyLocation) + "</small>" : "") +
          "</td><td>" + esc(tenant) + "</td><td>" + esc(owner) + "</td><td>" +
          esc(viewing.preferred_date || viewing.viewing_date || "Unspecified") + (viewing.preferred_time ? "<small class='admin-cell-note'>" + esc(viewing.preferred_time) + "</small>" : "") +
          "</td><td><span class='status-pill " + pill + "'>" + esc(status) + "</span></td><td class='admin-long-text'>" +
          esc(viewing.message || viewing.notes || "—") + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function renderApplications() {
    var query = String((document.getElementById("applicationSearch") || {}).value || "").trim().toLowerCase();
    var statusFilter = String((document.getElementById("applicationStatus") || {}).value || "").toLowerCase();
    var list = (state.applications || []).filter(function (application) {
      var property = propertyFor(application.property_id);
      var tenant = personLabel(application.tenant_id, application.applicant_name);
      var owner = personLabel(application.owner_id, application.owner_name);
      if (statusFilter && String(application.status || "submitted").toLowerCase() !== statusFilter) return false;
      var searchable = [
        application.id, application.status, application.message, application.applicant_email,
        application.applicant_phone, application.move_in_date,
        property && property.title, property && property.location,
        application.property_title, tenant, owner
      ].join(" ").toLowerCase();
      return !query || searchable.indexOf(query) !== -1;
    }).sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var meta = document.getElementById("applicationMeta");
    var box = document.getElementById("applicationsTable");
    if (meta) meta.textContent = "Showing " + list.length + " of " + (state.applications || []).length + " applications";
    if (!box) return;
    if (!list.length) {
      box.innerHTML = state.applicationError
        ? '<p class="admin-data-error">Rental applications could not be fully loaded: ' + esc(state.applicationError) + "</p>"
        : '<p class="ov-adm-empty">' + (state.applications.length ? "No applications match these filters." : "No rental applications have been recorded.") + "</p>";
      return;
    }
    box.innerHTML = (state.applicationError ? '<p class="admin-data-error">Some rental applications could not be loaded: ' + esc(state.applicationError) + "</p>" : "") +
      '<table class="admin-table"><thead><tr><th>Submitted</th><th>Property</th><th>Tenant</th><th>Owner</th><th>Move-in</th><th>Status</th><th>Application message</th></tr></thead><tbody>' +
      list.map(function (application) {
        var property = propertyFor(application.property_id);
        var tenant = personLabel(application.tenant_id, application.applicant_name);
        var owner = personLabel(application.owner_id, application.owner_name);
        var status = String(application.status || "submitted");
        var pill = status === "accepted" ? "approved" : status === "rejected" || status === "withdrawn" ? "rejected" : "pending";
        var propertyName = property ? property.title : (application.property_title || "Property");
        var detailHref = application.property_id
          ? '<a class="prop-link" href="../property-details.html?id=' + encodeURIComponent(application.property_id) + '" target="_blank" rel="noopener">' + esc(propertyName) + "</a>"
          : esc(propertyName);
        return "<tr><td>" + esc(dateLabel(application.created_at)) + "</td><td>" + detailHref +
          "</td><td>" + esc(tenant) + "</td><td>" + esc(owner) + "</td><td>" +
          esc(application.move_in_date || "—") + "</td><td><span class='status-pill " + pill + "'>" +
          esc(status.replace(/_/g, " ")) + "</span></td><td class='admin-long-text'>" +
          esc(application.message || "—") + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function renderNotifications() {
    var query = String((document.getElementById("notificationSearch") || {}).value || "").trim().toLowerCase();
    var readFilter = String((document.getElementById("notificationRead") || {}).value || "").toLowerCase();
    var list = (state.notifications || []).filter(function (notification) {
      var recipient = personLabel(notification.user_id, notification.user_email || "Account");
      if (readFilter === "read" && !notification.read) return false;
      if (readFilter === "unread" && notification.read) return false;
      var searchable = [
        notification.title, notification.message, notification.type,
        notification.link, recipient
      ].join(" ").toLowerCase();
      return !query || searchable.indexOf(query) !== -1;
    }).sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var meta = document.getElementById("notificationMeta");
    var box = document.getElementById("notificationsTable");
    if (meta) meta.textContent = "Showing " + list.length + " of " + (state.notifications || []).length + " notifications";
    if (!box) return;
    if (!list.length) {
      box.innerHTML = state.notificationError
        ? '<p class="admin-data-error">Notifications could not be fully loaded: ' + esc(state.notificationError) + " Apply migration 010_admin_activity_access.sql and confirm administrator read access is enabled.</p>"
        : '<p class="ov-adm-empty">' + (state.notifications.length ? "No notifications match these filters." : "No notifications have been recorded.") + "</p>";
      return;
    }
    box.innerHTML = (state.notificationError ? '<p class="admin-data-error">Some notifications could not be loaded: ' + esc(state.notificationError) + "</p>" : "") +
      '<table class="admin-table"><thead><tr><th>Sent</th><th>Recipient</th><th>Type</th><th>Notification</th><th>Read</th><th>Link</th></tr></thead><tbody>' +
      list.map(function (notification) {
        var recipient = personLabel(notification.user_id, notification.user_email || "Account");
        var status = notification.read ? "Read" : "Unread";
        var pill = notification.read ? "approved" : "pending";
        var link = String(notification.link || "");
        var linkCell = link
          ? '<span class="admin-long-text">' + esc(link) + "</span>"
          : "—";
        return "<tr><td>" + esc(dateLabel(notification.created_at)) + "</td><td>" + esc(recipient) +
          "</td><td>" + esc(notification.type || "info") + "</td><td><strong>" + esc(notification.title || "LeaseAccom") +
          "</strong><small class='admin-cell-note'>" + esc(notification.message || "") + "</small></td><td><span class='status-pill " +
          pill + "'>" + status + "</span></td><td>" + linkCell + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function renderConversations() {
    var query = String((document.getElementById("conversationSearch") || {}).value || "").trim().toLowerCase();
    var list = (state.conversations || []).filter(function (conversation) {
      var property = propertyFor(conversation.property_id);
      var tenant = personLabel(conversation.tenant_id, conversation.tenant_name);
      var owner = personLabel(conversation.owner_id, conversation.owner_name);
      var searchable = [
        conversation.id, conversation.subject, property && property.title,
        property && property.location, tenant, owner
      ].join(" ").toLowerCase();
      return !query || searchable.indexOf(query) !== -1;
    });
    var meta = document.getElementById("conversationMeta");
    var box = document.getElementById("conversationsList");
    if (meta) meta.textContent = "Showing " + list.length + " of " + (state.conversations || []).length + " conversations";
    if (!box) return;
    var errorMessage = state.conversationError
      ? '<p class="admin-data-error">Cannot load every conversation: ' + esc(state.conversationError) + " Apply migration 010_admin_activity_access.sql and confirm administrator read access is enabled.</p>"
      : "";
    if (!list.length) {
      box.innerHTML = errorMessage || '<p class="ov-adm-empty">' + (state.conversations.length ? "No conversations match this search." : "No conversations have been recorded.") + "</p>";
      return;
    }
    box.innerHTML = errorMessage + '<div class="admin-conversation-items">' + list.map(function (conversation) {
      var property = propertyFor(conversation.property_id);
      var propertyName = property ? property.title : (conversation.subject || "Property conversation");
      var tenant = personLabel(conversation.tenant_id, conversation.tenant_name);
      var owner = personLabel(conversation.owner_id, conversation.owner_name);
      return '<button type="button" class="admin-conversation-item' +
        (String(conversation.id) === String(selectedConversationId) ? " is-selected" : "") +
        '" data-conversation-id="' + esc(conversation.id) + '">' +
        "<strong>" + esc(propertyName) + "</strong><span>" + esc(tenant) + " ↔ " + esc(owner) +
        "</span><small>" + esc(dateLabel(conversation.last_message_at || conversation.created_at)) + "</small></button>";
    }).join("") + "</div>";

    box.querySelectorAll("[data-conversation-id]").forEach(function (button) {
      button.addEventListener("click", function () {
        loadConversationThread(button.getAttribute("data-conversation-id"));
      });
    });
  }

  async function loadConversationThread(id) {
    var client = sb();
    var conversation = (state.conversations || []).find(function (item) {
      return String(item.id) === String(id);
    });
    if (!client || !conversation) return;
    selectedConversationId = String(id);
    renderConversations();
    var property = propertyFor(conversation.property_id);
    var title = document.getElementById("conversationTitle");
    var participants = document.getElementById("conversationParticipants");
    var messagesBox = document.getElementById("conversationMessages");
    if (title) title.textContent = property ? (property.title || "Conversation") : (conversation.subject || "Property conversation");
    if (participants) participants.textContent =
      personLabel(conversation.tenant_id, conversation.tenant_name || "Tenant") +
      " ↔ " + personLabel(conversation.owner_id, conversation.owner_name || "Owner");
    if (messagesBox) messagesBox.innerHTML = '<p class="ov-adm-empty">Loading messages…</p>';
    try {
      var messages = [];
      var pageSize = 500;
      var offset = 0;
      while (true) {
        var res = await client.from("messages")
          .select("*")
          .eq("conversation_id", id)
          .order("created_at", { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (String(selectedConversationId) !== String(id)) return;
        if (res.error) {
          if (messagesBox) messagesBox.innerHTML = '<p class="admin-data-error">Cannot load this conversation: ' + esc(res.error.message) + " Apply migration 010_admin_activity_access.sql and confirm administrator read access is enabled.</p>";
          console.error("Admin messages could not be loaded:", res.error.message);
          return;
        }
        var page = res.data || [];
        messages = messages.concat(page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!messages.length) {
        if (messagesBox) messagesBox.innerHTML = '<p class="ov-adm-empty">This conversation has no messages yet.</p>';
        return;
      }
      if (messagesBox) messagesBox.innerHTML = messages.map(function (message) {
        var isTenant = String(message.sender_id) === String(conversation.tenant_id);
        var sender = isTenant
          ? personLabel(conversation.tenant_id, conversation.tenant_name || "Tenant")
          : personLabel(conversation.owner_id, conversation.owner_name || "Owner");
        return '<article class="admin-message"><div class="admin-message-meta"><strong>' + esc(sender) +
          "</strong><time>" + esc(dateLabel(message.created_at)) + "</time></div><p>" +
          esc(message.body || "") + "</p></article>";
      }).join("");
    } catch (error) {
      if (messagesBox) messagesBox.innerHTML = '<p class="admin-data-error">Conversation messages could not be loaded. ' + esc(error.message || "") + "</p>";
      console.error("Admin message loading failed:", error);
    }
  }

  function propertyStatus(p) {
    var verification = String(p.verification_status || "").trim().toLowerCase();
    var listing = String(p.listing_status || "").trim().toLowerCase();
    if (verification === "rejected" || listing === "rejected") return "rejected";
    if (verification === "approved" || ["approved", "live", "active"].indexOf(listing) !== -1) {
      return "approved";
    }
    return "pending";
  }

  function renderProperties() {
    var q = String((document.getElementById("propertySearch") || {}).value || "").trim().toLowerCase();
    var list = state.properties.filter(function (p) {
      var st = propertyStatus(p);
      if (propertyFilter && st !== propertyFilter) return false;
      if (propertyFilter === "rejected" && st !== "rejected") return false;
      if (!q) return true;
      return ((p.title || "") + " " + (p.city || "") + " " + (p.location || "") + " " + (p.id || ""))
        .toLowerCase().indexOf(q) !== -1;
    });

    var meta = document.getElementById("propertyMeta");
    if (meta) meta.textContent = "Showing " + list.length + " of " + state.properties.length + " properties";

    var box = document.getElementById("propertiesTable");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = state.propertyError
        ? '<p class="admin-data-error">Properties could not be loaded: ' + esc(state.propertyError) +
          " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
        : '<p class="ov-adm-empty">' + (state.properties.length ? "No properties match these filters." : "No property listings have been submitted.") + "</p>";
      return;
    }

    box.innerHTML = (state.propertyError
      ? '<p class="admin-data-error">Some properties could not be loaded: ' + esc(state.propertyError) +
        " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
      : "") +
      '<table class="admin-table"><thead><tr>' +
      "<th>Property</th><th>City</th><th>Price</th><th>Status</th><th>Featured</th><th>Actions</th>" +
      "</tr></thead><tbody>" +
      list.map(function (p) {
        var st = propertyStatus(p);
        var pill = st.indexOf("pending") !== -1 ? "pending" : st === "rejected" ? "rejected" : "approved";
        var img = p.cover_image || p.image || (Array.isArray(p.images) && p.images[0]) || "";
        var thumb = img
          ? '<img class="prop-thumb" src="' + esc(img) + '" alt="" onerror="this.style.opacity=0.3">'
          : '<div class="prop-thumb"></div>';
        var featured = p.featured === true || p.featured === "true";
        return (
          "<tr><td><div class='prop-cell'>" + thumb + "<div><strong><a class='prop-link' href='../property-details.html?id=" + encodeURIComponent(p.id) + "' target='_blank' rel='noopener'>" + esc(p.title || "Untitled") +
          "</a></strong><small>" + esc((p.bedrooms != null ? p.bedrooms + " Bed · " : "") + (p.property_type || p.type || "")) +
          "</small></div></div></td><td>" + esc(p.city || p.location || "—") + "</td><td>" + money(p.price) +
          '</td><td><span class="status-pill ' + pill + '">' + esc(st) +
          '</span></td><td><button type="button" class="star-btn' + (featured ? " is-on" : "") +
          '" data-prop-feature="' + esc(p.id) + '">' + (featured ? "★" : "☆") +
          '</button></td><td class="admin-row-actions">' +
          '<button type="button" class="btn btn-primary" data-prop-approve="' + esc(p.id) + '">Approve</button> ' +
          '<a class="btn" href="../property-details.html?id=' + encodeURIComponent(p.id) + '" target="_blank" rel="noopener">View on site</a> ' +
          '<button type="button" class="btn btn-danger" data-prop-reject="' + esc(p.id) + '">Reject</button></td></tr>'
        );
      }).join("") +
      "</tbody></table>";

    box.querySelectorAll("[data-prop-approve]").forEach(function (b) {
      b.addEventListener("click", function () {
        setPropertyStatus(b.getAttribute("data-prop-approve"), "approved", "live");
      });
    });
    box.querySelectorAll("[data-prop-reject]").forEach(function (b) {
      b.addEventListener("click", function () {
        setPropertyStatus(b.getAttribute("data-prop-reject"), "rejected", "rejected");
      });
    });
    box.querySelectorAll("[data-prop-feature]").forEach(function (b) {
      b.addEventListener("click", function () {
        toggleFeatured(b.getAttribute("data-prop-feature"));
      });
    });
  }


  async function notifyOwner(userId, title, message, type, link) {
    if (!userId) return;
    var client = sb();
    try {
      if (window.LeaseAccomCloud && typeof window.LeaseAccomCloud.notify === "function") {
        await window.LeaseAccomCloud.notify(userId, title, message, type || "info", link || null);
      } else if (client) {
        await client.from("notifications").insert({
          user_id: userId,
          title: title || "LeaseAccom",
          message: message || "",
          type: type || "info",
          link: link || null,
          read: false
        });
      }
    } catch (e) {
      console.warn("notifyOwner", e);
    }
    // Queue real email (Edge Function / Resend sends later)
    try {
      if (client) {
        var toEmail = null;
        try {
          var pr = await client.from("profiles").select("email").eq("id", userId).maybeSingle();
          toEmail = pr.data && pr.data.email;
        } catch (e2) {}
        await client.from("email_queue").insert({
          user_id: userId,
          to_email: toEmail || null,
          subject: title || "LeaseAccom",
          body: (message || "") + (link ? "\n\nOpen: " + link : "") + "\n\n— LeaseAccom",
          status: "pending"
        });
      }
    } catch (e) {
      console.warn("email_queue", e);
    }
  }

  async function writeAudit(action, entityType, entityId, detail) {
    var client = sb();
    if (!client) return;
    try {
      var actorId = state.profile && state.profile.id;
      var actorEmail = state.profile && state.profile.email;
      await client.from("audit_logs").insert({
        actor_id: actorId || null,
        actor_email: actorEmail || null,
        action: action,
        entity_type: entityType || null,
        entity_id: entityId != null ? String(entityId) : null,
        detail: detail || null
      });
    } catch (e) {
      console.warn("audit", e);
    }
  }

  function renderAudit() {
    var list = (state.auditLogs || []).slice().sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var meta = document.getElementById("auditMeta");
    if (meta) meta.textContent = "Showing " + list.length + " event(s)";
    var box = document.getElementById("auditTable");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<p class="ov-adm-empty">No audit events yet. Approve a listing or suspend a user to create one.</p>';
      return;
    }
    box.innerHTML =
      '<table class="admin-table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead><tbody>' +
      list
        .map(function (r) {
          return (
            "<tr><td>" +
            esc(String(r.created_at || "").replace("T", " ").slice(0, 19)) +
            "</td><td>" +
            esc(r.actor_email || (r.actor_id ? String(r.actor_id).slice(0, 8) + "…" : "—")) +
            "</td><td><strong>" +
            esc(r.action) +
            "</strong></td><td>" +
            esc((r.entity_type || "") + (r.entity_id ? " · " + String(r.entity_id).slice(0, 8) : "")) +
            "</td><td>" +
            esc(r.detail || "—") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>";
  }

  function renderEmailQueue() {
    var list = (state.emailQueue || []).slice().sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    var meta = document.getElementById("emailMeta");
    if (meta) meta.textContent = "Showing " + list.length + " email(s)";
    var box = document.getElementById("emailTable");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<p class="ov-adm-empty">No emails queued yet. Admin notifications also create email_queue rows.</p>';
      return;
    }
    box.innerHTML =
      '<table class="admin-table"><thead><tr><th>Status</th><th>To</th><th>Subject</th><th>Created</th><th>Error</th></tr></thead><tbody>' +
      list
        .map(function (r) {
          var st = String(r.status || "pending").toLowerCase();
          var pill = st === "sent" ? "approved" : st === "failed" ? "rejected" : "pending";
          return (
            "<tr><td><span class='status-pill " +
            pill +
            "'>" +
            esc(r.status || "pending") +
            "</span></td><td>" +
            esc(r.to_email || (r.user_id ? String(r.user_id).slice(0, 8) + "…" : "—")) +
            "</td><td>" +
            esc(r.subject || "—") +
            "</td><td>" +
            esc(String(r.created_at || "").slice(0, 16)) +
            "</td><td>" +
            esc(r.error || "—") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>";
  }


  async function setPropertyStatus(id, verification, listing) {
    var client = sb();
    if (!client) return;
    if (verification === "approved") {
      try {
        var flagRes = await client.from("platform_settings").select("value").eq("key", "platform_flags").maybeSingle();
        if (flagRes.error) {
          console.warn("Could not load listing approval flags:", flagRes.error.message);
        }
        var flags = (flagRes.data && flagRes.data.value) || {};
        if (flags.requireOwnerVerif) {
          var prop = state.properties.find(function (x) { return String(x.id) === String(id); });
          var ownerId = prop && (prop.owner_id || prop.user_id);
          if (ownerId) {
            var pr = await client.from("profiles").select("verification_status, account_type").eq("id", ownerId).maybeSingle();
            var vs = String((pr.data && pr.data.verification_status) || "").toLowerCase();
            if (vs !== "verified" && vs !== "approved") {
              alert("Settings require owner verification before a listing can go live. This owner is not verified yet.");
              return;
            }
          }
        }
      } catch (error) {
        console.warn("Could not verify owner approval requirements:", error);
      }
    }
    var res;
    try {
      res = await client.from("properties").update({
        verification_status: verification,
        listing_status: listing
      }).eq("id", id).select("id, verification_status, listing_status");
    } catch (error) {
      alert("Could not save the listing decision: " + (error.message || "Please try again."));
      return;
    }
    if (res.error) { alert(res.error.message); return; }
    if (!Array.isArray(res.data) || !res.data.length) {
      alert("No property was updated. Confirm admin permissions and try again.");
      return;
    }
    try {
      var prop = state.properties.find(function (x) { return String(x.id) === String(id); });
      var ownerId = prop && (prop.owner_id || prop.user_id);
      var title = (prop && prop.title) || "Your listing";
      if (ownerId && verification === "approved") {
        await notifyOwner(
          ownerId,
          "Your property is now live",
          '"' + title + '" is approved and visible to tenants on LeaseAccom.',
          "success",
          "property-details.html?id=" + encodeURIComponent(id)
        );
      }
      if (ownerId && verification === "rejected") {
        await notifyOwner(
          ownerId,
          "Listing not approved",
          '"' + title + '" was not approved. Please review details and resubmit if needed.',
          "warning",
          "owner-dashboard.html"
        );
      }
      await writeAudit(
        verification === "approved" ? "property.approve" : "property.reject",
        "property",
        id,
        title
      );
    } catch (error) {
      console.warn("Listing decision was saved, but follow-up actions failed:", error);
    }
    await loadOverviewData();
  }

  async function toggleFeatured(id) {
    var client = sb();
    if (!client) return;
    var p = state.properties.find(function (x) { return String(x.id) === String(id); });
    if (!p) return;
    var next = !(p.featured === true || p.featured === "true");
    var res = await client.from("properties").update({ featured: next }).eq("id", id);
    if (res.error) { alert(res.error.message); return; }
    await loadOverviewData();
  }

  function renderUsers() {
    var q = String((document.getElementById("userSearch") || {}).value || "").toLowerCase();
    var role = (document.getElementById("userType") || {}).value || "";
    var status = (document.getElementById("userStatus") || {}).value || "";
    var list = state.users.filter(function (u) {
      if (role && String(u.account_type || "") !== role) return false;
      if (status === "suspended" && u.account_status !== "suspended") return false;
      if (status === "active" && u.account_status === "suspended") return false;
      if (!q) return true;
      return ((u.full_name || "") + " " + (u.phone || "") + " " + (u.id || "")).toLowerCase().indexOf(q) !== -1;
    });

    var tenants = state.users.filter(function (u) { return u.account_type === "tenant"; }).length;
    var owners = state.users.filter(function (u) { return u.account_type === "owner"; }).length;
    var suspended = state.users.filter(function (u) { return u.account_status === "suspended"; }).length;

    var stats = document.getElementById("userStatsGrid");
    if (stats) {
      stats.innerHTML =
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-group"></i></div><div class="kpi-value">' + tenants +
        '</div><div class="kpi-label">Tenants</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-home"></i></div><div class="kpi-value">' + owners +
        '</div><div class="kpi-label">Owners</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-block"></i></div><div class="kpi-value">' + suspended +
        '</div><div class="kpi-label">Suspended</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-user"></i></div><div class="kpi-value">' + state.users.length +
        '</div><div class="kpi-label">All users</div></div>';
    }

    var meta = document.getElementById("userMeta");
    if (meta) meta.textContent = "Showing " + list.length + " of " + state.users.length + " users";

    var box = document.getElementById("usersTable");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = state.userError
        ? '<p class="admin-data-error">User profiles could not be loaded: ' + esc(state.userError) +
          " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
        : '<p class="ov-adm-empty">' + (state.users.length ? "No users match these filters." : "No users have registered yet.") + "</p>";
      return;
    }

    box.innerHTML = (state.userError
      ? '<p class="admin-data-error">Some user profiles could not be loaded: ' + esc(state.userError) +
        " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
      : "") +
      '<table class="admin-table"><thead><tr>' +
      "<th>Name</th><th>Role</th><th>Status</th><th>Verification</th><th>Actions</th>" +
      "</tr></thead><tbody>" +
      list.map(function (u) {
        var initials = String(u.full_name || "U").trim().split(/\s+/).map(function (w) {
          return w[0];
        }).slice(0, 2).join("").toUpperCase() || "U";
        var st = u.account_status === "suspended" ? "suspended" : "active";
        return (
          "<tr><td><div class='user-cell'><div class='user-avatar'>" + esc(initials) +
          "</div><div><strong>" + esc(u.full_name || u.id) +
          "</strong></div></div></td><td><span class='status-pill role'>" + esc(u.account_type || "—") +
          "</span></td><td><span class='status-pill " + st + "'>" + esc(u.account_status || "active") +
          "</span></td><td>" + esc(u.verification_status || "—") +
          '</td><td class="admin-row-actions">' +
          '<button type="button" class="btn btn-primary" data-user-profile="' + esc(u.id) + '">View profile</button> ' +
          '<button type="button" class="btn" data-user-role="' + esc(u.id) + '">Change role</button> ' +
          '<button type="button" class="btn btn-danger" data-user-suspend="' + esc(u.id) + '">' +
          (u.account_status === "suspended" ? "Unsuspend" : "Suspend") + "</button></td></tr>"
        );
      }).join("") +
      "</tbody></table>";

    box.querySelectorAll("[data-user-suspend]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        toggleSuspend(btn.getAttribute("data-user-suspend"));
      });
    });
    box.querySelectorAll("[data-user-role]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        changeRole(btn.getAttribute("data-user-role"));
      });
    });
    box.querySelectorAll("[data-user-profile]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openUserProfile(btn.getAttribute("data-user-profile"));
      });
    });
  }

  async function toggleSuspend(id) {
    var client = sb();
    if (!client) return;
    var u = state.users.find(function (x) { return String(x.id) === String(id); });
    if (!u) return;
    if (String(u.account_type).toLowerCase() === "admin") {
      alert("Cannot suspend an admin.");
      return;
    }
    var next = u.account_status === "suspended" ? "active" : "suspended";
    var res = await client.from("profiles").update({ account_status: next }).eq("id", id);
    if (res.error) { alert(res.error.message); return; }
    try {
      if (next === "suspended") {
        await notifyOwner(id, "Account suspended", "Your LeaseAccom account was suspended. Contact support if you believe this is a mistake.", "warning", "index.html");
      } else {
        await notifyOwner(id, "Account reactivated", "Your LeaseAccom account is active again.", "success", "index.html");
      }
      await writeAudit(next === "suspended" ? "user.suspend" : "user.unsuspend", "profile", id, "");
    } catch (e) {}
    await loadOverviewData();
  }

  async function changeRole(id) {
    var client = sb();
    if (!client) return;
    var u = state.users.find(function (x) { return String(x.id) === String(id); });
    if (!u) return;
    if (String(u.account_type).toLowerCase() === "admin") {
      alert("Cannot change admin role here.");
      return;
    }
    var role = prompt("Set role: tenant or owner", u.account_type || "tenant");
    if (!role) return;
    role = String(role).toLowerCase().trim();
    if (role !== "tenant" && role !== "owner") {
      alert("Only tenant or owner.");
      return;
    }
    var res = await client.from("profiles").update({ account_type: role }).eq("id", id);
    if (res.error) { alert(res.error.message); return; }
    await loadOverviewData();
  }


  function renderVerification() {
    var list = (state.verifications || []).filter(function (v) {
      var st = String(v.status || "pending").toLowerCase();
      if (!verFilter) return true;
      if (verFilter === "approved") return st === "verified" || st === "approved";
      return st === verFilter || (verFilter === "pending" && st.indexOf("pending") !== -1);
    });

    var meta = document.getElementById("verMeta");
    if (meta) {
      meta.textContent = "Showing " + list.length + " of " + (state.verifications || []).length + " applications";
    }

    var box = document.getElementById("verificationTable");
    if (!box) return;

    if (!list.length) {
      box.innerHTML = state.verificationError
        ? '<p class="admin-data-error">Owner verification requests could not be loaded: ' + esc(state.verificationError) +
          " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
        : '<p class="ov-adm-empty">' + (state.verifications.length ? "No verification applications match this filter." : "No owner verification requests have been submitted.") + "</p>";
      return;
    }

    box.innerHTML = (state.verificationError
      ? '<p class="admin-data-error">Some owner verification requests could not be loaded: ' + esc(state.verificationError) +
        " Apply migrations/009_admin_read_policies.sql and migrations/013_role_access_hardening.sql.</p>"
      : "") +
      '<table class="admin-table"><thead><tr>' +
      "<th>Full name</th><th>Phone</th><th>NIN / ID</th><th>ID type</th><th>City</th><th>Documents</th><th>Status</th><th>Actions</th>" +
      "</tr></thead><tbody>" +
      list
        .map(function (v) {
          var st = String(v.status || "pending").toLowerCase();
          var pill = st === "approved" || st === "verified" ? "approved" : st === "rejected" ? "rejected" : "pending";
          var name = v.full_name || v.owner_name || v.email || (v.owner_id ? String(v.owner_id).slice(0, 8) + "…" : "—");
          var phone = v.phone || v.phone_number || "—";
          var nin = v.nin || v.id_number || v.national_id || "—";
          var idType = v.id_type || v.national_id_type || v.document_type || "—";
          var city = v.city || v.state || "—";
          var idPath = v.id_file_url || v.id_url || v.national_id_url ||
            (/^https?:\/\//i.test(String(v.id_file_path || "")) ? v.id_file_path : "");
          var proofPath = v.proof_file_url || v.proof_url || v.ownership_url ||
            (/^https?:\/\//i.test(String(v.proof_file_path || "")) ? v.proof_file_path : "");
          var docs = '<div class="ver-docs">';
          if (idPath) {
            docs += '<div><a href="' + esc(idPath) + '" target="_blank" rel="noopener"><img class="ver-doc" src="' + esc(idPath) + '" alt="ID" onerror="this.alt=\'ID\'"></a><span class="ver-doc-label">ID</span></div>';
          }
          if (proofPath) {
            docs += '<div><a href="' + esc(proofPath) + '" target="_blank" rel="noopener"><img class="ver-doc" src="' + esc(proofPath) + '" alt="Proof" onerror="this.alt=\'Proof\'"></a><span class="ver-doc-label">Proof</span></div>';
          }
          if (!idPath && !proofPath) docs += "<span>—</span>";
          docs += "</div>";

          return (
            "<tr><td class='ver-name-cell'><strong>" +
            esc(name) +
            "</strong></td><td>" +
            esc(phone) +
            "</td><td>" +
            esc(nin) +
            "</td><td>" +
            esc(idType) +
            "</td><td>" +
            esc(city) +
            "</td><td>" +
            docs +
            '</td><td><span class="status-pill ' +
            pill +
            '">' +
            esc(v.status || "pending") +
            '</span></td><td class="admin-row-actions">' +
            (pill === "pending"
              ? '<button type="button" class="btn btn-primary" data-ver-approve="' +
                esc(v.id) +
                '">Verify</button> ' +
                '<button type="button" class="btn btn-danger" data-ver-reject="' +
                esc(v.id) +
                '">Reject</button>'
              : "<span style='color:var(--la-muted);font-size:12px'>Done</span>") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>";

    box.querySelectorAll("[data-ver-approve]").forEach(function (b) {
      b.addEventListener("click", function () {
        setVerificationStatus(b.getAttribute("data-ver-approve"), "approved");
      });
    });
    box.querySelectorAll("[data-ver-reject]").forEach(function (b) {
      b.addEventListener("click", function () {
        var note = prompt("Optional rejection reason for the owner:", "");
        setVerificationStatus(b.getAttribute("data-ver-reject"), "rejected", note || "");
      });
    });
  }

  async function setVerificationStatus(id, status, reviewNote) {
    var client = sb();
    if (!client) return;
    var row = (state.verifications || []).find(function (x) {
      return String(x.id) === String(id);
    });
    if (!row || !row.owner_id) {
      alert("This verification request is missing its owner account. Refresh the queue and try again.");
      return;
    }

    var dbStatus = status === "approved" ? "verified" : status;
    var cloud = window.LeaseAccomCloud;
    if (!cloud || typeof cloud.reviewOwnerVerification !== "function") {
      alert("Owner verification updates are unavailable. Reload the admin dashboard and try again.");
      return;
    }
    var review;
    try {
      review = await cloud.reviewOwnerVerification(id, dbStatus, reviewNote);
    } catch (error) {
      alert("Could not save the owner verification decision: " + (error.message || "Please try again."));
      return;
    }
    if (!review || !review.ok) {
      alert("Could not save the owner verification decision: " + ((review && review.error) || "Please try again."));
      return;
    }

    var verifiedAt = dbStatus === "verified"
      ? (review.profile && review.profile.verified_at) || new Date().toISOString()
      : null;
    var ownerProfile = Object.assign({}, review.profile || profileFor(row.owner_id) || {}, {
      id: row.owner_id,
      email: (review.profile && review.profile.email) || row.email || "",
      verification_status: dbStatus,
      verificationStatus: dbStatus,
      ownerVerificationStatus: dbStatus,
      verified: dbStatus === "verified",
      verified_at: verifiedAt,
      verifiedAt: verifiedAt,
      promoType: (review.profile && (review.profile.promo_type || review.profile.promoType)) || "",
      promoEndsAt: (review.profile && (review.profile.promo_ends_at || review.profile.promoEndsAt)) || "",
      plan: (review.profile && (review.profile.plan || review.profile.subscription_plan)) || "free",
      subscriptionPlan: (review.profile && (review.profile.subscription_plan || review.profile.plan)) || "free",
      createdAt: (review.profile && (review.profile.created_at || review.profile.createdAt)) || ""
    });
    if (dbStatus === "verified" && window.LeaseAccomPlans &&
        typeof window.LeaseAccomPlans.grantFoundingPromo === "function") {
      ownerProfile = window.LeaseAccomPlans.grantFoundingPromo(ownerProfile) || ownerProfile;
    }

    if (dbStatus === "verified" && ownerProfile.promoType && ownerProfile.promoEndsAt) {
      var promoSave;
      try {
        promoSave = await client.from("profiles").update({
          promo_type: ownerProfile.promoType,
          promo_ends_at: ownerProfile.promoEndsAt
        }).eq("id", row.owner_id);
      } catch (error) {
        promoSave = { error: error };
      }
      if (promoSave.error) {
        await loadOverviewData();
        alert("Owner verified, but the launch promo could not be saved: " + promoSave.error.message);
        return;
      }
    }

    try {
      var cachedUsers = JSON.parse(localStorage.getItem("leaseaccomUsers") || "[]");
      if (Array.isArray(cachedUsers)) {
        var cachedIndex = cachedUsers.findIndex(function (user) {
          return String(user.id) === String(row.owner_id);
        });
        if (cachedIndex >= 0) {
          cachedUsers[cachedIndex] = Object.assign({}, cachedUsers[cachedIndex], ownerProfile);
          localStorage.setItem("leaseaccomUsers", JSON.stringify(cachedUsers));
        }
      }
    } catch (error) {
      console.warn("Could not update the local owner profile cache:", error);
    }

    if (dbStatus === "verified") {
      await notifyOwner(
        row.owner_id,
        "Owner verification approved",
        "Your identity documents were verified. You can list properties on LeaseAccom.",
        "success",
        "owner-dashboard.html"
      );
    } else {
      await notifyOwner(
        row.owner_id,
        "Owner verification rejected",
        "Your verification was not approved. Please resubmit clear documents.",
        "warning",
        "owner-verification.html"
      );
    }
    await writeAudit(
      dbStatus === "verified" ? "verification.approve" : "verification.reject",
      "owner_verification",
      id,
      row.full_name || ""
    );
    await loadOverviewData();
  }



  function openUserProfile(id) {
    selectedUserId = id;
    renderUserProfile();
    // show profile section without requiring nav link
    document.querySelectorAll(".admin-section").forEach(function (s) {
      s.classList.toggle("is-active", s.getAttribute("data-section-panel") === "user-profile");
    });
    document.querySelectorAll(".admin-nav a").forEach(function (x) {
      x.classList.remove("is-active");
    });
    var usersLink = document.querySelector('.admin-nav a[data-section="users"]');
    if (usersLink) usersLink.classList.add("is-active");
    var title = document.getElementById("topbarTitle");
    if (title) title.textContent = "User profile";
    document.querySelectorAll("#mobileBottomNav [data-section]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-section") === "users");
    });
  }

  function renderUserProfile() {
    var u = (state.users || []).find(function (x) {
      return String(x.id) === String(selectedUserId);
    });
    if (!u) {
      var empty = document.getElementById("profileDetails");
      if (empty) empty.innerHTML = '<p class="ov-adm-empty">User not found.</p>';
      return;
    }

    var listings = (state.properties || []).filter(function (p) {
      return String(p.owner_id || p.user_id || "") === String(u.id);
    });
    var viewings = (state.viewings || []).filter(function (v) {
      return (
        String(v.tenant_id || v.user_id || "") === String(u.id) ||
        String(v.owner_id || "") === String(u.id)
      );
    });
    var apps = (state.applications || []).filter(function (a) {
      return (
        String(a.tenant_id || a.user_id || "") === String(u.id) ||
        String(a.owner_id || "") === String(u.id)
      );
    });

    var title = document.getElementById("profileTitle");
    if (title) title.textContent = u.full_name || "User profile";
    var sub = document.getElementById("profileSub");
    if (sub) {
      sub.textContent =
        (u.account_type || "user") +
        " · " +
        (u.account_status || "active") +
        " · id " +
        String(u.id).slice(0, 8) +
        "…";
    }

    var kpis = document.getElementById("profileKpis");
    if (kpis) {
      kpis.innerHTML =
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-buildings"></i></div><div class="kpi-value">' +
        listings.length +
        '</div><div class="kpi-label">Listings</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-calendar"></i></div><div class="kpi-value">' +
        viewings.length +
        '</div><div class="kpi-label">Viewings</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-file"></i></div><div class="kpi-value">' +
        apps.length +
        '</div><div class="kpi-label">Applications</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-badge-check"></i></div><div class="kpi-value">' +
        esc(u.verification_status || "—") +
        '</div><div class="kpi-label">Verification</div></div>';
    }

    var details = document.getElementById("profileDetails");
    if (details) {
      details.innerHTML =
        '<dl class="profile-dl">' +
        "<div><dt>Full name</dt><dd>" +
        esc(u.full_name || "—") +
        "</dd></div>" +
        "<div><dt>Role</dt><dd>" +
        esc(u.account_type || "—") +
        "</dd></div>" +
        "<div><dt>Status</dt><dd>" +
        esc(u.account_status || "active") +
        "</dd></div>" +
        "<div><dt>Phone</dt><dd>" +
        esc(u.phone || "—") +
        "</dd></div>" +
        "<div><dt>Verification</dt><dd>" +
        esc(u.verification_status || "—") +
        "</dd></div>" +
        "<div><dt>User id</dt><dd style=\"font-size:11px;word-break:break-all\">" +
        esc(u.id) +
        "</dd></div>" +
        "</dl>";
    }

    var actions = document.getElementById("profileActions");
    if (actions) {
      if (String(u.account_type).toLowerCase() === "admin") {
        actions.innerHTML = "<p style='color:var(--la-muted);font-size:13px'>Admin account — limited actions.</p>";
      } else {
        actions.innerHTML =
          '<button type="button" class="btn" data-profile-role="' +
          esc(u.id) +
          '">Change role</button> ' +
          '<button type="button" class="btn btn-danger" data-profile-suspend="' +
          esc(u.id) +
          '">' +
          (u.account_status === "suspended" ? "Unsuspend" : "Suspend") +
          "</button>";
        actions.querySelectorAll("[data-profile-role]").forEach(function (b) {
          b.addEventListener("click", function () {
            changeRole(b.getAttribute("data-profile-role")).then(function () {
              openUserProfile(selectedUserId);
            });
          });
        });
        actions.querySelectorAll("[data-profile-suspend]").forEach(function (b) {
          b.addEventListener("click", function () {
            toggleSuspend(b.getAttribute("data-profile-suspend")).then(function () {
              openUserProfile(selectedUserId);
            });
          });
        });
      }
    }

    var listBox = document.getElementById("profileListings");
    if (listBox) {
      if (!listings.length) {
        listBox.innerHTML = '<p class="ov-adm-empty">No listings linked to this user.</p>';
      } else {
        listBox.innerHTML =
          '<table class="admin-table"><thead><tr><th>Title</th><th>City</th><th>Price</th><th>Status</th></tr></thead><tbody>' +
          listings
            .map(function (p) {
              return (
                "<tr><td><a class=\"prop-link\" href=\"../property-details.html?id=" +
                encodeURIComponent(p.id) + "\" target=\"_blank\" rel=\"noopener\">" +
                esc(p.title || "—") +
                "</a></td><td>" +
                esc(p.city || p.location || "—") +
                "</td><td>" +
                money(p.price) +
                "</td><td>" +
                esc(p.verification_status || p.listing_status || "—") +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table>";
      }
    }

    var vBox = document.getElementById("profileViewings");
    if (vBox) {
      if (!viewings.length) {
        vBox.innerHTML = '<p class="ov-adm-empty">No viewings.</p>';
      } else {
        vBox.innerHTML =
          '<ul class="activity-list">' +
          viewings
            .slice(0, 20)
            .map(function (v) {
              return (
                "<li><strong>" +
                esc(v.status || "viewing") +
                "</strong><span>" +
                esc(v.preferred_date || v.created_at || "") +
                " · property " +
                esc(String(v.property_id || "").slice(0, 8)) +
                "…</span></li>"
              );
            })
            .join("") +
          "</ul>";
      }
    }

    var aBox = document.getElementById("profileApplications");
    if (aBox) {
      if (!apps.length) {
        aBox.innerHTML = '<p class="ov-adm-empty">No applications.</p>';
      } else {
        aBox.innerHTML =
          '<ul class="activity-list">' +
          apps
            .slice(0, 20)
            .map(function (a) {
              return (
                "<li><strong>" +
                esc(a.status || "application") +
                "</strong><span>" +
                esc(a.created_at || "") +
                " · property " +
                esc(String(a.property_id || "").slice(0, 8)) +
                "…</span></li>"
              );
            })
            .join("") +
          "</ul>";
      }
    }
  }



  function renderPayments() {
    var payKpis = document.getElementById("payKpis");
    if (payKpis) {
      payKpis.innerHTML =
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-credit-card"></i></div><div class="kpi-value">' +
        state.payments.length +
        '</div><div class="kpi-label">Payment records</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-diamond"></i></div><div class="kpi-value">' +
        state.subscriptions.length +
        '</div><div class="kpi-label">Subscriptions</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-home"></i></div><div class="kpi-value">' +
        state.users.filter(function (u) { return u.account_type === "owner"; }).length +
        '</div><div class="kpi-label">Owners</div></div>' +
        '<div class="kpi-card"><div class="kpi-icon"><i class="bx bx-time"></i></div><div class="kpi-value">—</div><div class="kpi-label">Paystack (soon)</div></div>';
    }

        // plan cards are static HTML matching public plans page
    var payBox = document.getElementById("paymentsTable");
    if (payBox) {
      if (!state.payments.length) {
        payBox.innerHTML = '<p class="ov-adm-empty">No payment rows yet. They appear after Paystack (or manual inserts).</p>';
      } else {
        payBox.innerHTML =
          '<table class="admin-table"><thead><tr><th>ID</th><th>Amount</th><th>Status</th><th>Reference</th><th>Date</th></tr></thead><tbody>' +
          state.payments
            .map(function (p) {
              return (
                "<tr><td>" +
                esc(String(p.id).slice(0, 8)) +
                "…</td><td>" +
                money(p.amount || p.amount_kobo / 100) +
                "</td><td>" +
                esc(p.status || "—") +
                "</td><td>" +
                esc(p.reference || p.paystack_ref || "—") +
                "</td><td>" +
                esc(String(p.created_at || "").slice(0, 10)) +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table>";
      }
    }

    var subBox = document.getElementById("subscriptionsTable");
    if (subBox) {
      if (!state.subscriptions.length) {
        subBox.innerHTML = '<p class="ov-adm-empty">No subscription rows yet. Use “Assign plan” below or wait for Paystack.</p>';
      } else {
        subBox.innerHTML =
          '<table class="admin-table"><thead><tr><th>Owner</th><th>Plan</th><th>Status</th><th>Updated</th></tr></thead><tbody>' +
          state.subscriptions
            .map(function (s) {
              return (
                "<tr><td>" +
                esc(String(s.owner_id || s.user_id || "").slice(0, 8)) +
                "…</td><td>" +
                esc(s.plan || s.plan_id || "—") +
                "</td><td>" +
                esc(s.status || "—") +
                "</td><td>" +
                esc(String(s.updated_at || s.created_at || "").slice(0, 10)) +
                "</td></tr>"
              );
            })
            .join("") +
          "</tbody></table>";
      }
    }

    var sel = document.getElementById("assignOwnerSelect");
    if (sel) {
      var owners = state.users.filter(function (u) {
        return u.account_type === "owner";
      });
      var cur = sel.value;
      sel.innerHTML =
        '<option value="">Select owner…</option>' +
        owners
          .map(function (o) {
            return (
              '<option value="' +
              esc(o.id) +
              '">' +
              esc(o.full_name || o.id) +
              "</option>"
            );
          })
          .join("");
      if (cur) sel.value = cur;
    }
  }

  async function assignOwnerPlan() {
    var msg = document.getElementById("assignPlanMsg");
    var ownerId = (document.getElementById("assignOwnerSelect") || {}).value;
    var plan = (document.getElementById("assignPlanSelect") || {}).value;
    if (!ownerId || !plan) {
      if (msg) msg.textContent = "Choose an owner and a plan.";
      return;
    }
    var client = sb();
    if (!client) return;

    // Try profiles.plan / subscription_plan column first
    var res = await client
      .from("profiles")
      .update({ plan: plan, subscription_plan: plan })
      .eq("id", ownerId);
    if (res.error) {
      // try subscriptions upsert-style insert
      var res2 = await client.from("subscriptions").insert({
        owner_id: ownerId,
        user_id: ownerId,
        plan: plan,
        status: "active"
      });
      if (res2.error) {
        if (msg) {
          msg.textContent =
            res.error.message +
            " / " +
            res2.error.message +
            " — add column plan on profiles or fix subscriptions table.";
        }
        return;
      }
    }
    if (msg) msg.textContent = "Plan saved as “" + plan + "” for this owner.";
    try { await writeAudit("plan.assign", "profile", ownerId, plan); } catch (e) {}
    await loadOverviewData();
  }



  var defaultLimits = { free: 5, business: 15, enterprise: 30 };
  var defaultFlags = {
    maintenance: false,
    newSignups: true,
    requireOwnerVerif: false,
    featuredOnlyPaid: true
  };

  async function loadSettingsRow(key) {
    var client = sb();
    if (!client) return null;
    try {
      var res = await client.from("platform_settings").select("value").eq("key", key).maybeSingle();
      if (res.error || !res.data) return null;
      return res.data.value;
    } catch (e) {
      return null;
    }
  }

  async function saveSettingsRow(key, value) {
    var client = sb();
    if (!client) return { error: { message: "No client" } };
    return client.from("platform_settings").upsert({
      key: key,
      value: value,
      updated_at: new Date().toISOString()
    });
  }

  async function renderSettings() {
    var limits = (await loadSettingsRow("listing_limits")) || defaultLimits;
    var flags = (await loadSettingsRow("platform_flags")) || defaultFlags;
    var support = (await loadSettingsRow("support_contact")) || {};

    var map = {
      limitFree: limits.free,
      limitBusiness: limits.business,
      limitEnterprise: limits.enterprise
    };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && map[id] != null) el.value = map[id];
    });

    var fMaint = document.getElementById("flagMaintenance");
    var fSign = document.getElementById("flagNewSignups");
    var fVer = document.getElementById("flagRequireOwnerVerif");
    var fFeat = document.getElementById("flagFeaturedOnlyPaid");
    if (fMaint) fMaint.checked = !!flags.maintenance;
    if (fSign) fSign.checked = flags.newSignups !== false;
    if (fVer) fVer.checked = !!flags.requireOwnerVerif;
    if (fFeat) fFeat.checked = flags.featuredOnlyPaid !== false;

    var em = document.getElementById("settingSupportEmail");
    var ph = document.getElementById("settingSupportPhone");
    if (em && support.email) em.value = support.email;
    if (ph && support.phone) ph.value = support.phone;
  }

  async function saveLimits() {
    var msg = document.getElementById("limitsMsg");
    var value = {
      free: Number((document.getElementById("limitFree") || {}).value) || 0,
      business: Number((document.getElementById("limitBusiness") || {}).value) || 0,
      enterprise: Number((document.getElementById("limitEnterprise") || {}).value) || 0
    };
    var res = await saveSettingsRow("listing_limits", value);
    if (res.error) {
      if (msg) msg.textContent = res.error.message + " — create platform_settings table (SQL in this page).";
      return;
    }
    if (msg) msg.textContent = "Limits saved.";
  }

  async function saveFlags() {
    var msg = document.getElementById("flagsMsg");
    var value = {
      maintenance: !!(document.getElementById("flagMaintenance") || {}).checked,
      newSignups: !!(document.getElementById("flagNewSignups") || {}).checked,
      requireOwnerVerif: !!(document.getElementById("flagRequireOwnerVerif") || {}).checked,
      featuredOnlyPaid: !!(document.getElementById("flagFeaturedOnlyPaid") || {}).checked
    };
    var res = await saveSettingsRow("platform_flags", value);
    if (res.error) {
      if (msg) msg.textContent = res.error.message;
      return;
    }
    if (msg) msg.textContent = "Flags saved.";
  }

  async function saveSupport() {
    var msg = document.getElementById("supportMsg");
    var value = {
      email: ((document.getElementById("settingSupportEmail") || {}).value || "").trim(),
      phone: ((document.getElementById("settingSupportPhone") || {}).value || "").trim()
    };
    var res = await saveSettingsRow("support_contact", value);
    if (res.error) {
      if (msg) msg.textContent = res.error.message;
      return;
    }
    if (msg) msg.textContent = "Support contact saved.";
  }



  var reportFilter = "open";

  function renderReports() {
    var cloud = state.reports || [];
    var local = [];
    try {
      local = JSON.parse(localStorage.getItem("leaseaccomListingReports") || "[]") || [];
    } catch (e) {}
    var merged = cloud.slice();
    local.forEach(function (r) {
      var id = r.id || r.propertyId;
      if (!merged.some(function (c) { return String(c.id) === String(r.id); })) {
        merged.push({
          id: r.id,
          property_id: r.propertyId || r.property_id,
          reason: r.reason,
          status: r.status || "open",
          listing_title: r.title || r.listing_title,
          created_at: r.at || r.created_at
        });
      }
    });

    var list = merged.filter(function (r) {
      var st = String(r.status || "open").toLowerCase();
      if (!reportFilter) return true;
      if (reportFilter === "open") return st === "open" || st === "pending";
      return st === reportFilter;
    });

    var meta = document.getElementById("reportMeta");
    if (meta) meta.textContent = "Showing " + list.length + " report(s)";

    var box = document.getElementById("reportsTable");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<p class="ov-adm-empty">No reports in this filter. Reports appear when someone uses Report on a property page.</p>';
      return;
    }

    box.innerHTML =
      '<table class="admin-table"><thead><tr><th>Listing</th><th>Reason</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead><tbody>' +
      list
        .map(function (r) {
          var pid = r.property_id || r.propertyId || "";
          var title = r.listing_title || r.title || (pid ? String(pid).slice(0, 8) + "…" : "—");
          var view = pid
            ? '<a class="btn" href="../property-details.html?id=' +
              encodeURIComponent(pid) +
              '" target="_blank" rel="noopener">View listing</a> ' +
              '<a class="btn" href="../messages.html" target="_blank" rel="noopener" title="Open messages to review related chat">Messages</a> '
            : '<a class="btn" href="../messages.html" target="_blank" rel="noopener">Messages</a> ';
          var st = String(r.status || "open").toLowerCase();
          return (
            "<tr><td><strong>" +
            esc(title) +
            "</strong></td><td>" +
            esc(r.reason || "—") +
            '</td><td><span class="status-pill ' +
            (st === "resolved" ? "approved" : "pending") +
            '">' +
            esc(r.status || "open") +
            "</span></td><td>" +
            esc(String(r.created_at || r.at || "").slice(0, 10)) +
            '</td><td class="admin-row-actions">' +
            view +
            (st !== "resolved"
              ? '<button type="button" class="btn btn-primary" data-report-resolve="' +
                esc(r.id) +
                '">Resolve</button>'
              : "") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>";

    box.querySelectorAll("[data-report-resolve]").forEach(function (b) {
      b.addEventListener("click", function () {
        resolveReport(b.getAttribute("data-report-resolve"));
      });
    });
  }

  async function resolveReport(id) {
    var client = sb();
    if (client && id && String(id).indexOf("rep-") !== 0) {
      var res = await client.from("reports").update({ status: "resolved" }).eq("id", id);
      if (res.error) alert(res.error.message);
    }
    try {
      var local = JSON.parse(localStorage.getItem("leaseaccomListingReports") || "[]") || [];
      local = local.map(function (r) {
        if (String(r.id) === String(id)) r.status = "resolved";
        return r;
      });
      localStorage.setItem("leaseaccomListingReports", JSON.stringify(local));
    } catch (e) {}
    await loadOverviewData();
  }



  async function renderCms() {
    var cms = (await loadSettingsRow("cms")) || {};
    var map = {
      cmsHeroBadge: cms.heroBadge,
      cmsHeroTitle: cms.heroTitle,
      cmsHeroTitleSpan: cms.heroTitleSpan,
      cmsHeroSubtitle: cms.heroSubtitle,
      cmsHeroVideo: cms.heroVideoUrl,
      cmsHeroImage: cms.heroImageUrl,
      cmsAdHeadline: cms.adHeadline,
      cmsAdBody: cms.adBody,
      cmsAdLink: cms.adLink,
      cmsFeaturedTitle: cms.featuredSectionTitle,
      cmsFeaturedSub: cms.featuredSectionSub,
      cmsFooterText: cms.footerText
    };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && map[id] != null) el.value = map[id];
    });
    var ad = document.getElementById("cmsAdEnabled");
    if (ad) ad.checked = !!cms.adEnabled;
    if (cms.primaryColor) {
      var pc = document.getElementById("cmsPrimary");
      var ph = document.getElementById("cmsPrimaryHex");
      if (pc) pc.value = cms.primaryColor;
      if (ph) ph.value = cms.primaryColor;
    }
    if (cms.accentColor) {
      var ac = document.getElementById("cmsAccent");
      var ah = document.getElementById("cmsAccentHex");
      if (ac) ac.value = cms.accentColor;
      if (ah) ah.value = cms.accentColor;
    }
  }

  async function saveCms() {
    var msg = document.getElementById("cmsMsg");
    var primary = (document.getElementById("cmsPrimaryHex") || {}).value || (document.getElementById("cmsPrimary") || {}).value;
    var accent = (document.getElementById("cmsAccentHex") || {}).value || (document.getElementById("cmsAccent") || {}).value;
    var value = {
      heroBadge: ((document.getElementById("cmsHeroBadge") || {}).value || "").trim(),
      heroTitle: ((document.getElementById("cmsHeroTitle") || {}).value || "").trim(),
      heroTitleSpan: ((document.getElementById("cmsHeroTitleSpan") || {}).value || "").trim(),
      heroSubtitle: ((document.getElementById("cmsHeroSubtitle") || {}).value || "").trim(),
      heroVideoUrl: ((document.getElementById("cmsHeroVideo") || {}).value || "").trim(),
      heroImageUrl: ((document.getElementById("cmsHeroImage") || {}).value || "").trim(),
      primaryColor: primary || "#0d7547",
      accentColor: accent || "#8ce0b2",
      adEnabled: !!(document.getElementById("cmsAdEnabled") || {}).checked,
      adHeadline: ((document.getElementById("cmsAdHeadline") || {}).value || "").trim(),
      adBody: ((document.getElementById("cmsAdBody") || {}).value || "").trim(),
      adLink: ((document.getElementById("cmsAdLink") || {}).value || "").trim(),
      featuredSectionTitle: ((document.getElementById("cmsFeaturedTitle") || {}).value || "").trim(),
      featuredSectionSub: ((document.getElementById("cmsFeaturedSub") || {}).value || "").trim(),
      footerText: ((document.getElementById("cmsFooterText") || {}).value || "").trim()
    };
    var res = await saveSettingsRow("cms", value);
    if (res.error) {
      if (msg) msg.textContent = res.error.message;
      return;
    }
    try {
      localStorage.setItem("leaseaccomCmsPublished", JSON.stringify(value));
    } catch (e) {}
    if (msg) msg.textContent = "CMS published. Refresh the homepage to see changes.";
  }


  function bindNav() {
    document.querySelectorAll(".admin-nav [data-section]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var id = a.getAttribute("data-section");
        document.querySelectorAll(".admin-nav a").forEach(function (x) {
          x.classList.toggle("is-active", x === a);
        });
        document.querySelectorAll(".admin-section").forEach(function (s) {
          s.classList.toggle("is-active", s.getAttribute("data-section-panel") === id);
        });
        var title = document.getElementById("topbarTitle");
        if (title) title.textContent = a.textContent.trim();
        document.querySelectorAll("#mobileBottomNav [data-section]").forEach(function (b) {
          b.classList.toggle("is-active", b.getAttribute("data-section") === id);
        });
        var sidebar = document.querySelector(".admin-sidebar");
        if (sidebar) sidebar.classList.remove("is-open");
      });
    });

    document.querySelectorAll("[data-go]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        goSection(btn.getAttribute("data-go"));
      });
    });

    document.querySelectorAll("[data-prop-filter]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        propertyFilter = chip.getAttribute("data-prop-filter") || "";
        document.querySelectorAll("[data-prop-filter]").forEach(function (c) {
          c.classList.toggle("is-active", c === chip);
        });
        renderProperties();
      });
    });

    var search = document.getElementById("propertySearch");
    if (search) search.addEventListener("input", renderProperties);

    ["viewingSearch", "viewingStatus"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderViewings);
      el.addEventListener("change", renderViewings);
    });

    ["applicationSearch", "applicationStatus"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderApplications);
      el.addEventListener("change", renderApplications);
    });

    ["notificationSearch", "notificationRead"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderNotifications);
      el.addEventListener("change", renderNotifications);
    });

    var conversationSearch = document.getElementById("conversationSearch");
    if (conversationSearch) conversationSearch.addEventListener("input", renderConversations);

    ["userSearch", "userType", "userStatus"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderUsers);
      el.addEventListener("change", renderUsers);
    });

    var menuBtn = document.getElementById("mobileMenuBtn");
    var sidebar = document.querySelector(".admin-sidebar");
    if (menuBtn && sidebar) {
      menuBtn.addEventListener("click", function () {
        sidebar.classList.toggle("is-open");
      });
    }


    document.querySelectorAll("[data-ver-filter]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        verFilter = chip.getAttribute("data-ver-filter") || "";
        document.querySelectorAll("[data-ver-filter]").forEach(function (c) {
          c.classList.toggle("is-active", c === chip);
        });
        renderVerification();
      });
    });

    document.querySelectorAll("#mobileBottomNav [data-section]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        goSection(btn.getAttribute("data-section"));
      });
    });
  }

  async function boot() {
    bindNav();
    var refreshData = document.getElementById("refreshAdminData");
    if (refreshData) {
      refreshData.addEventListener("click", async function () {
        var status = document.getElementById("adminRefreshStatus");
        refreshData.disabled = true;
        if (status) status.textContent = "Refreshing…";
        try {
          await loadOverviewData();
          if (status) status.textContent = "Updated " + new Date().toLocaleTimeString("en-NG", {
            hour: "2-digit",
            minute: "2-digit"
          });
        } catch (error) {
          console.error("Admin dashboard refresh failed:", error);
          if (status) status.textContent = "Refresh failed. Check your connection and try again.";
        } finally {
          refreshData.disabled = false;
        }
      });
    }
    var back = document.getElementById("backToUsers");
    if (back) {
      back.addEventListener("click", function () {
        goSection("users");
      });
    }
    document.querySelectorAll("[data-report-filter]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        reportFilter = chip.getAttribute("data-report-filter") || "";
        document.querySelectorAll("[data-report-filter]").forEach(function (c) {
          c.classList.toggle("is-active", c === chip);
        });
        renderReports();
      });
    });
    var assignBtn = document.getElementById("btnAssignPlan");
    if (assignBtn) assignBtn.addEventListener("click", assignOwnerPlan);
    var btnL = document.getElementById("btnSaveLimits");
    if (btnL) btnL.addEventListener("click", saveLimits);
    var btnF = document.getElementById("btnSaveFlags");
    if (btnF) btnF.addEventListener("click", saveFlags);
    var btnS = document.getElementById("btnSaveSupport");
    if (btnS) btnS.addEventListener("click", saveSupport);
    var btnCms = document.getElementById("btnSaveCms");
    if (btnCms) btnCms.addEventListener("click", saveCms);
    var cp = document.getElementById("cmsPrimary");
    var cph = document.getElementById("cmsPrimaryHex");
    if (cp && cph) {
      cp.addEventListener("input", function () { cph.value = cp.value; });
      cph.addEventListener("change", function () { if (/^#/.test(cph.value)) cp.value = cph.value; });
    }
    var ca = document.getElementById("cmsAccent");
    var cah = document.getElementById("cmsAccentHex");
    if (ca && cah) {
      ca.addEventListener("input", function () { cah.value = ca.value; });
      cah.addEventListener("change", function () { if (/^#/.test(cah.value)) ca.value = cah.value; });
    }


    var form = document.getElementById("adminLoginForm");
    if (form) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        var err = document.getElementById("adminLoginError");
        if (err) err.textContent = "";
        var email = document.getElementById("adminEmail").value.trim();
        var password = document.getElementById("adminCode").value;
        var client = sb();
        if (!client) {
          if (err) err.textContent = "Supabase client missing";
          return;
        }
        var res = await client.auth.signInWithPassword({ email: email, password: password });
        if (res.error) {
          if (err) err.textContent = res.error.message;
          return;
        }
        var profile = await requireAdmin();
        if (profile) await loadOverviewData();
      });
    }

    var logout = document.getElementById("adminLogout");
    if (logout) {
      logout.addEventListener("click", async function () {
        var client = sb();
        if (client) await client.auth.signOut();
        showLogin("");
      });
    }

    var existing = await requireAdmin();
    if (existing) {
      await loadOverviewData();
      var requestedSection = String(window.location.hash || "").replace(/^#/, "");
      if (requestedSection) goSection(requestedSection);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

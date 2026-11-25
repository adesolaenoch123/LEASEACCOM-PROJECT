/**
 * LeaseAccom owner mobile bottom navigation — present on all owner pages
 */
(function () {
  "use strict";
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  if (!/owner-|add-property/.test(page)) return;

  var items = [
    { href: "index.html", icon: "bx-home-alt", label: "Home", match: /^index\.html$/ },
    { href: "owner-dashboard.html#myProperties", icon: "bx-building-house", label: "Properties", match: /add-property|owner-properties/ },
    { href: "map.html", icon: "bx-map-pin", label: "Map", match: /^map\.html$/ },
    { href: "owner-messages.html", icon: "bx-message-dots", label: "Messages", match: /owner-messages/ },
    { href: "owner-dashboard.html", icon: "bx-user", label: "Profile", match: /owner-dashboard|owner-verification|owner-storefront|owner-payments|owner-plans/ }
  ];

  function install() {
    if (document.querySelector(".la-owner-bottom-nav")) return;
    var nav = document.createElement("nav");
    nav.className = "la-owner-bottom-nav la-bottom-nav";
    nav.setAttribute("aria-label", "Owner navigation");
    nav.innerHTML = items
      .map(function (item) {
        var active = item.match.test(page)
          ? " is-active"
          : "";
        if (location.hash === "#myProperties" && item.label === "Properties") active = " is-active";
        var icon = item.label === "Map"
          ? '<svg class="la-map-pin-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>'
          : '<i class="bx ' + item.icon + '" aria-hidden="true"></i>';
        return (
          '<a href="' +
          item.href +
          '" class="' +
          active.trim() +
          '">' +
          icon +
          '<span>' +
          item.label +
          "</span></a>"
        );
      })
      .join("");
    document.body.appendChild(nav);
    document.body.classList.add("la-has-bottom-nav");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install);
  } else {
    install();
  }
})();

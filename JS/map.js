(function () {
  "use strict";

  var DEFAULT_CENTER = { lat: 6.5244, lng: 3.3792 };
  var DEFAULT_IMAGE = "IMAGES/leaseaccom-logo-icon.png";
  var properties = [];
  var markers = [];
  var userMarker = null;
  var accuracyCircle = null;
  var userPosition = null;
  var map = null;
  var infoWindow = null;
  var filteredProperties = [];

  var mapElement = document.getElementById("nearbyMap");
  var statusElement = document.getElementById("mapStatus");
  var listingsElement = document.getElementById("nearbyListings");
  var searchInput = document.getElementById("nearbySearch");
  var typeFilter = document.getElementById("mapTypeFilter");
  var filterPanel = document.getElementById("mapFilterPanel");
  var filterToggle = document.getElementById("mapFilterToggle");

  function setStatus(message, isError) {
    statusElement.textContent = message || "";
    statusElement.classList.toggle("is-error", !!isError);
    statusElement.classList.toggle("is-hidden", !message);
  }

  function escapeText(value) {
    return String(value == null ? "" : value);
  }

  function safeImage(property) {
    var image = property.image || property.cover_image || (Array.isArray(property.images) && property.images[0]) || DEFAULT_IMAGE;
    image = String(image);
    return /^(https?:\/\/|data:image\/|\/|\.{1,2}\/|IMAGES\/)/i.test(image) ? image : DEFAULT_IMAGE;
  }

  function propertyType(property) {
    return String(property.type || property.property_type || property.category || "").trim().toLowerCase();
  }

  function isPublicRental(property) {
    var verification = String(property.verification_status || property.verificationStatus || "").trim().toLowerCase();
    var listing = String(property.listing_status || property.listingStatus || "").trim().toLowerCase();
    if (verification === "rejected" || listing === "rejected" || listing === "paused" || listing === "draft") return false;
    var approvedOrLive = verification === "approved" || verification === "verified" ||
      ["approved", "live", "active"].indexOf(listing) !== -1 ||
      property.verified === true || property.verified === "true";
    if (!approvedOrLive) return false;

    var purpose = String(property.purpose || property.listing_type || "").trim().toLowerCase();
    if (purpose && !["rent", "rental", "lease", "shortlet", "short-let"].includes(purpose)) return false;
    var type = propertyType(property);
    return !/(commercial|office|hotel|lodg|shop|retail)/.test(type);
  }

  function hasCoordinates(property) {
    var rawLat = property.lat != null ? property.lat : property.latitude;
    var rawLng = property.lng != null ? property.lng : property.longitude;
    if (rawLat == null || rawLng == null || String(rawLat).trim() === "" || String(rawLng).trim() === "") return false;
    var lat = Number(rawLat);
    var lng = Number(rawLng);
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }

  function coordinates(property) {
    return {
      lat: Number(property.lat != null ? property.lat : property.latitude),
      lng: Number(property.lng != null ? property.lng : property.longitude)
    };
  }

  function placeName(property) {
    var place = String(property.location || property.city || property.state || "Nigeria");
    return place.split(",")[0].trim();
  }

  function shortTitle(property) {
    var bedrooms = Number(property.bedrooms);
    var type = propertyType(property);
    var typeName = /apartment|flat/.test(type) ? "Flat" : type ? type.charAt(0).toUpperCase() + type.slice(1) : "Home";
    return bedrooms > 0 ? bedrooms + " Bed " + typeName + " · " + placeName(property) : (property.title || "Nearby home");
  }

  function priceText(property) {
    var amount = Number(property.price) || 0;
    var formatted = new Intl.NumberFormat("en-NG", {
      notation: amount >= 1000000 ? "compact" : "standard",
      maximumFractionDigits: 1
    }).format(amount);
    var period = String(property.period || "year").replace(/^per\s+/i, "");
    return "₦" + formatted + " / " + period;
  }

  function propertyUrl(property) {
    return "property-details.html?id=" + encodeURIComponent(String(property.id));
  }

  function makeListingCard(property) {
    var link = document.createElement("a");
    link.className = "nearby-card";
    link.href = propertyUrl(property);
    link.setAttribute("aria-label", shortTitle(property) + ", " + priceText(property));

    var image = document.createElement("img");
    image.src = safeImage(property);
    image.alt = "";
    image.loading = "lazy";
    link.appendChild(image);

    var copy = document.createElement("span");
    copy.className = "nearby-card-copy";
    var title = document.createElement("strong");
    title.textContent = shortTitle(property);
    var price = document.createElement("span");
    price.textContent = priceText(property);
    copy.appendChild(title);
    copy.appendChild(price);
    link.appendChild(copy);
    return link;
  }

  function renderListings(list) {
    listingsElement.replaceChildren();
    if (!list.length) {
      var empty = document.createElement("div");
      empty.className = "nearby-empty";
      empty.textContent = properties.length
        ? "No homes match your search. Try another location or filter."
        : "No approved rental listings are available nearby yet.";
      listingsElement.appendChild(empty);
      return;
    }

    list.slice(0, 8).forEach(function (property) {
      listingsElement.appendChild(makeListingCard(property));
    });
  }

  function pinIcon() {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="42" height="50" viewBox="0 0 42 50"><path d="M21 2C10.5 2 2 10.5 2 21c0 14 19 27 19 27s19-13 19-27C40 10.5 31.5 2 21 2Z" fill="#087747" stroke="#fff" stroke-width="3"/><path d="M12 21.5 21 14l9 7.5v10h-6v-7h-6v7h-6z" fill="#fff"/><path d="M10 21.5 21 12l11 9.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return {
      url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(42, 50),
      anchor: new google.maps.Point(21, 48)
    };
  }

  function makeMarkerCard(property) {
    var card = document.createElement("article");
    card.className = "map-marker-card";
    var image = document.createElement("img");
    image.src = safeImage(property);
    image.alt = "";
    var copy = document.createElement("div");
    copy.className = "map-marker-copy";
    var title = document.createElement("strong");
    title.textContent = shortTitle(property);
    var price = document.createElement("span");
    price.textContent = priceText(property);
    var view = document.createElement("a");
    view.href = propertyUrl(property);
    view.textContent = "View";
    copy.appendChild(title);
    copy.appendChild(price);
    copy.appendChild(view);
    card.appendChild(image);
    card.appendChild(copy);
    return card;
  }

  function setUserLocation(position) {
    userPosition = {
      lat: position.coords.latitude,
      lng: position.coords.longitude
    };
    var location = new google.maps.LatLng(userPosition.lat, userPosition.lng);
    if (userMarker) userMarker.setMap(null);
    if (accuracyCircle) accuracyCircle.setMap(null);
    userMarker = new google.maps.Marker({
      map: map,
      position: location,
      title: "Your location",
      zIndex: 1000,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 8,
        fillColor: "#1687ff",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 3
      }
    });
    accuracyCircle = new google.maps.Circle({
      map: map,
      center: location,
      radius: Math.max(10, Number(position.coords.accuracy) || 0),
      fillColor: "#4285f4",
      fillOpacity: 0.13,
      strokeColor: "#4285f4",
      strokeOpacity: 0.24,
      strokeWeight: 1,
      clickable: false
    });
    setStatus("Showing homes near your location.");
    fitMap();
  }

  function fitMap() {
    if (!map) return;
    var bounds = new google.maps.LatLngBounds();
    var points = 0;
    if (userPosition) {
      bounds.extend(userPosition);
      points += 1;
    }
    filteredProperties.forEach(function (property) {
      if (!hasCoordinates(property)) return;
      bounds.extend(coordinates(property));
      points += 1;
    });
    if (points > 1) {
      map.fitBounds(bounds, { top: 120, right: 34, bottom: 250, left: 34 });
    } else if (points === 1) {
      map.setCenter(userPosition || coordinates(filteredProperties.find(hasCoordinates)));
      map.setZoom(13);
    } else {
      map.setCenter(DEFAULT_CENTER);
      map.setZoom(12);
    }
  }

  function renderMarkers() {
    markers.forEach(function (marker) { marker.setMap(null); });
    markers = [];
    if (infoWindow) infoWindow.close();
    if (!map) return;

    filteredProperties.forEach(function (property) {
      if (!hasCoordinates(property)) return;
      var marker = new google.maps.Marker({
        map: map,
        position: coordinates(property),
        title: shortTitle(property),
        icon: pinIcon()
      });
      marker.addListener("click", function () {
        infoWindow.setContent(makeMarkerCard(property));
        infoWindow.open({ map: map, anchor: marker });
      });
      markers.push(marker);
    });
    fitMap();
  }

  function applyFilters() {
    var query = String(searchInput.value || "").trim().toLowerCase();
    var type = String(typeFilter.value || "").toLowerCase();
    filteredProperties = properties.filter(function (property) {
      var haystack = [property.title, property.location, property.city, property.state, propertyType(property)]
        .join(" ").toLowerCase();
      var propertyKinds = propertyType(property);
      var typeMatches = !type || propertyKinds.indexOf(type) !== -1 ||
        (type === "apartment" && propertyKinds.indexOf("flat") !== -1) ||
        (type === "shortlet" && /short.?let/.test(propertyKinds));
      return typeMatches && (!query || haystack.indexOf(query) !== -1);
    });
    renderListings(filteredProperties);
    renderMarkers();
  }

  async function loadProperties() {
    var cloud = window.LeaseAccomCloud;
    if (cloud && typeof cloud.listLiveProperties === "function" && cloud.hasSb && cloud.hasSb()) {
      var result = await cloud.listLiveProperties();
      if (!result.ok) {
        if (window.LeaseAccomLiveMode && window.LeaseAccomLiveMode.allowLocalFallback()) {
          console.warn("Nearby cloud listings failed; using local demo listings.", result.error);
        } else {
          throw new Error(result.error || "Could not load approved rental listings.");
        }
      } else {
        return result.data || [];
      }
    }

    var dataLayer = window.LeaseAccomData;
    if (dataLayer && typeof dataLayer.fetchLiveProperties === "function" && dataLayer.hasSupabase && dataLayer.hasSupabase()) {
      var live = await dataLayer.fetchLiveProperties();
      if (Array.isArray(live)) return live;
      if (window.LeaseAccomLiveMode && window.LeaseAccomLiveMode.allowLocalFallback()) {
        console.warn("Nearby cloud listings are unavailable; using local demo listings.");
      } else {
        throw new Error("Could not load approved rental listings from LeaseAccom.");
      }
    }

    if (window.LeaseAccomLiveMode && window.LeaseAccomLiveMode.allowLocalFallback()) {
      if (typeof window.loadLeaseAccomPropertyCatalog === "function") {
        await window.loadLeaseAccomPropertyCatalog();
      }
      return Array.isArray(window.properties) ? window.properties : [];
    }
    return [];
  }

  function onGoogleMapsReady() {
    if (!mapElement || !window.google || !google.maps) {
      setStatus("Google Maps could not be initialized. Check the Maps JavaScript API setup.", true);
      return;
    }
    map = new google.maps.Map(mapElement, {
      center: DEFAULT_CENTER,
      zoom: 12,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      clickableIcons: false,
      gestureHandling: "greedy",
      zoomControl: true
    });
    infoWindow = new google.maps.InfoWindow();
    applyFilters();

    var locate = document.getElementById("mapLocate");
    locate.addEventListener("click", function () {
      if (userPosition) {
        map.panTo(userPosition);
        map.setZoom(14);
      } else if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(setUserLocation, function () {
          setStatus("Location is unavailable. Showing homes around Lagos.", true);
        }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
      }
    });

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(setUserLocation, function () {
        setStatus("Location unavailable — showing available homes around Lagos.");
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    } else {
      setStatus("Location is not supported on this device — showing Lagos.");
    }
  }

  function loadGoogleMaps() {
    var key = String(window.LEASEACCOM_GOOGLE_MAPS_KEY || "").trim();
    if (!key) {
      setStatus("Google Maps API key is missing. Add it to JS/config.js to enable the map.", true);
      return;
    }
    window.initLeaseAccomGoogleMap = onGoogleMapsReady;
    var script = document.createElement("script");
    script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) +
      "&callback=initLeaseAccomGoogleMap&loading=async";
    script.async = true;
    script.defer = true;
    script.onerror = function () {
      setStatus("Google Maps could not be loaded. Check the API key and Maps JavaScript API access.", true);
    };
    document.head.appendChild(script);
  }

  filterToggle.addEventListener("click", function () {
    var expanded = filterToggle.getAttribute("aria-expanded") === "true";
    filterToggle.setAttribute("aria-expanded", String(!expanded));
    filterPanel.hidden = expanded;
  });
  typeFilter.addEventListener("change", applyFilters);
  searchInput.addEventListener("input", applyFilters);

  loadProperties().then(function (list) {
    properties = (Array.isArray(list) ? list : []).filter(isPublicRental);
    applyFilters();
    loadGoogleMaps();
  }).catch(function (error) {
    console.error("Nearby listings could not be loaded.", error);
    properties = [];
    applyFilters();
    loadGoogleMaps();
    var message = error && error.message ? error.message : "Nearby listings could not be loaded.";
    if (!String(window.LEASEACCOM_GOOGLE_MAPS_KEY || "").trim()) {
      message += " Add your Google Maps API key in JS/config.js to enable the map.";
    }
    setStatus(message, true);
  });
})();

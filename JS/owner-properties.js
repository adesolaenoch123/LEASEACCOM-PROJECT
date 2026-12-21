document.addEventListener("DOMContentLoaded", () => {
    const grid = document.getElementById("ownerPropertyGrid");
    if (!grid || !Array.isArray(window.properties)) return;

    const params = new URLSearchParams(location.search);
    const ownerId = params.get("ownerId");
    const ownerName = (params.get("ownerName") || "").trim().toLowerCase();
    const properties = window.properties.filter(property =>
        String(property.verificationStatus || "").toLowerCase() !== "rejected" &&
        (ownerId
            ? String(property.ownerId) === ownerId
            : String(property.ownerName || "").trim().toLowerCase() === ownerName)
    );
    const owner = properties[0]?.ownerName || params.get("ownerName") || "Property Owner";
    document.getElementById("ownerTitle").textContent = `Properties by ${owner}`;
    document.getElementById("ownerSubtitle").textContent =
        `${properties.length} public ${properties.length === 1 ? "listing" : "listings"} on LeaseAccom.`;

    const money = value => `₦${new Intl.NumberFormat("en-NG").format(Number(value) || 0)}`;
    if (!properties.length) {
        grid.hidden = true;
        document.getElementById("ownerEmpty").hidden = false;
        return;
    }

    grid.innerHTML = properties.map(property => {
        const propertyId = encodeURIComponent(String(property.id));
        const image = escapePropertyHtml(
            property.image || property.images?.[0] || "IMAGES/leaseaccom-logo-full.png"
        );
        const title = escapePropertyHtml(property.title || "Property");
        const location = escapePropertyHtml(property.location || property.city || "Nigeria");
        const period = escapePropertyHtml(property.period || "");
        const bedrooms = escapePropertyHtml(property.bedrooms ?? 0);
        const bathrooms = escapePropertyHtml(property.bathrooms ?? 0);
        const verified = property.verified ||
            String(property.verificationStatus).toLowerCase() === "approved";

        return `<article class="property-card">
            <a href="property-details.html?id=${propertyId}" class="property-image-wrap">
                <img src="${image}" alt="${title}" loading="lazy">
            </a>
            <div class="property-card-body">
                <span class="badge">${verified
                    ? '<i class="bx bx-badge-check"></i> Verified'
                    : "Pending Verification"}</span>
                <h3>${title}</h3>
                <p class="property-location"><i class="bx bx-map"></i> ${location}</p>
                <div class="property-meta">
                    <span><i class="bx bx-bed"></i> ${bedrooms} bed</span>
                    <span><i class="bx bx-bath"></i> ${bathrooms} bath</span>
                </div>
                <strong class="property-price">${money(property.price)} <small>/ ${period}</small></strong>
            </div>
        </article>`;
    }).join("");
});

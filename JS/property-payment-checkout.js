(function () {
    "use strict";

    function selectedPropertyId() {
        const fromUrl = new URLSearchParams(window.location.search).get("id");
        if (fromUrl) return String(fromUrl);
        try {
            const selected = JSON.parse(localStorage.getItem("selectedProperty") || "null");
            return selected && selected.id != null ? String(selected.id) : "";
        } catch (error) {
            return "";
        }
    }

    function currentProperty() {
        const id = selectedPropertyId();
        return Array.isArray(window.properties)
            ? window.properties.find(function (item) { return String(item.id) === id; })
            : null;
    }

    function addCheckoutButton() {
        const property = currentProperty();
        const details = document.getElementById("propertyDetails");
        const card = details && details.querySelector(".booking-card");
        if (!property || !card || document.getElementById("payPropertyBtn")) return;

        const purpose = String(property.purpose || "").trim().toLowerCase();
        if (purpose !== "rent" && purpose !== "sale") return;
        const availability = String(
            property.availabilityStatus || property.availability_status || "available"
        ).trim().toLowerCase();
        if (availability !== "available") return;

        const button = document.createElement("button");
        button.type = "button";
        button.id = "payPropertyBtn";
        button.className = "primary-btn full-btn";
        button.textContent = purpose === "sale"
            ? "Pay sale price + confirmed fees"
            : "Pay rent + confirmed fees";

        const note = document.createElement("p");
        note.className = "secure-note";
        note.textContent = "Checkout includes the advertised price and owner-specified fees. Estimates are not charged.";

        const anchor = card.querySelector(".booking-note");
        if (anchor) {
            anchor.after(note);
            note.before(button);
        } else {
            card.prepend(note, button);
        }

        const costNote = details.querySelector(".cost-note");
        if (costNote) {
            costNote.textContent = "Checkout charges the advertised price and fees explicitly entered by the owner. Any estimate shown above is excluded.";
        }

        button.addEventListener("click", async function () {
            if (!window.LeaseAccomApi || typeof window.LeaseAccomApi.request !== "function") {
                if (typeof window.leaseaccomToast === "function") {
                    window.leaseaccomToast("Secure property checkout is not available right now.", "error");
                }
                return;
            }

            const originalText = button.textContent;
            button.disabled = true;
            button.setAttribute("aria-busy", "true");
            button.textContent = "Preparing secure checkout…";
            try {
                const checkout = await window.LeaseAccomApi.request("/property-payments/initialize", {
                    method: "POST",
                    body: { property_id: String(property.id) }
                });
                const destination = new URL(checkout.authorization_url);
                if (
                    destination.protocol !== "https:" ||
                    (destination.hostname !== "paystack.com" && !destination.hostname.endsWith(".paystack.com"))
                ) {
                    throw new Error("Paystack returned an invalid checkout address.");
                }
                window.location.assign(destination.href);
            } catch (error) {
                if (error && /Please log in|sign in/i.test(error.message || "")) {
                    window.location.href = "login.html";
                    return;
                }
                button.disabled = false;
                button.removeAttribute("aria-busy");
                button.textContent = originalText;
                if (typeof window.leaseaccomToast === "function") {
                    window.leaseaccomToast(error.message || "Could not start secure checkout.", "error");
                }
            }
        });
    }

    document.addEventListener("DOMContentLoaded", function () {
        const details = document.getElementById("propertyDetails");
        if (!details) return;
        const observer = new MutationObserver(addCheckoutButton);
        observer.observe(details, { childList: true, subtree: true });
        addCheckoutButton();
    });
})();

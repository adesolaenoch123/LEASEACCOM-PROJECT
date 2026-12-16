(function () {
    "use strict";

    const activeKeys = new Set();
    let activeDialog = null;

    function currentUser() {
        const keys = [
            "leaseaccomCurrentUser",
            "leasehubCurrentUser",
            "leaseHubCurrentUser",
            "currentUser"
        ];
        for (const key of keys) {
            try {
                const user = JSON.parse(localStorage.getItem(key) || "null");
                if (user && (user.id || user.email)) return user;
            } catch (error) {
                console.warn("LeaseAccom guidance could not read the signed-in user.", error);
            }
        }
        return null;
    }

    function seenKey(user, role, key) {
        const account = String(user.id || user.email).toLowerCase();
        return `leaseaccom.guidance.v1.${account}.${role}.${key}`;
    }

    function wasSeen(storageKey) {
        try {
            return localStorage.getItem(storageKey) === "true";
        } catch (error) {
            console.warn("LeaseAccom guidance preference could not be read.", error);
            return activeKeys.has(storageKey);
        }
    }

    function markSeen(storageKey) {
        activeKeys.add(storageKey);
        try {
            localStorage.setItem(storageKey, "true");
        } catch (error) {
            console.warn("LeaseAccom guidance preference could not be saved.", error);
        }
    }

    function show(role, key, title, message) {
        const user = currentUser();
        if (!user || activeDialog) return false;
        const accountType = String(user.accountType || user.account_type || "").toLowerCase();
        if (accountType !== role) return false;

        const storageKey = seenKey(user, role, key);
        if (wasSeen(storageKey)) return false;
        markSeen(storageKey);

        const dialog = document.createElement("dialog");
        dialog.className = "leaseaccom-guidance";
        dialog.setAttribute("aria-labelledby", "leaseaccom-guidance-title");

        const icon = document.createElement("span");
        icon.className = "leaseaccom-guidance__icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = role === "owner" ? "i" : "?";

        const heading = document.createElement("h2");
        heading.id = "leaseaccom-guidance-title";
        heading.textContent = title;

        const body = document.createElement("p");
        body.textContent = message;

        const close = document.createElement("button");
        close.type = "button";
        close.className = "primary-btn";
        close.textContent = "Got it";
        close.addEventListener("click", function () {
            if (typeof dialog.close === "function") dialog.close();
            else dialog.removeAttribute("open");
        });

        const actions = document.createElement("div");
        actions.className = "leaseaccom-guidance__actions";
        actions.appendChild(close);
        dialog.append(icon, heading, body, actions);
        document.body.appendChild(dialog);
        activeDialog = dialog;
        dialog.addEventListener("close", function () {
            dialog.remove();
            activeDialog = null;
        }, { once: true });

        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
        close.focus();
        return true;
    }

    window.LeaseAccomGuidance = {
        showOnce: show
    };

    document.addEventListener("DOMContentLoaded", function () {
        window.setTimeout(function () {
            const user = currentUser();
            if (!user) return;
            const role = String(user.accountType || user.account_type || "").toLowerCase();
            const isOwnerDashboard = document.body.dataset.ownerPage === "dashboard";
            const isTenantDashboard = document.body.dataset.leaseaccomPage === "tenant-dashboard";
            const isAddPropertyPage = Boolean(document.getElementById("addPropertyForm"));
            if (role === "owner" && isOwnerDashboard) {
                show("owner", "welcome", "Welcome to your owner dashboard",
                    "Start by completing your profile and verification. Add a property when you’re ready; it stays pending review until approved, and you’ll get a notification when it goes live.");
            } else if (role === "owner" && isAddPropertyPage) {
                show("owner", "add-property", "Before you submit a property",
                    "Use accurate details and clear photos. After submission, your listing stays pending review; you’ll receive a notification when it is approved and live.");
            } else if (role === "tenant" && isTenantDashboard) {
                show("tenant", "welcome", "Welcome to LeaseAccom",
                    "Browse available properties, save the ones you like, and request a viewing or send an application from a property page. You’ll receive updates in your notifications.");
            }
        }, 700);
    });
})();

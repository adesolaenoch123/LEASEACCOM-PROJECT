(function () {
    "use strict";

    function setResult(title, message, status, retry) {
        const heading = document.getElementById("paymentResultTitle");
        const body = document.getElementById("paymentResultMessage");
        const icon = document.getElementById("paymentResultIcon");
        const button = document.getElementById("paymentVerifyAgain");
        if (heading) heading.textContent = title;
        if (body) body.textContent = message;
        if (icon) {
            icon.textContent = status === "paid" ? "✓" : status === "refund_pending" ? "!" : "…";
            icon.dataset.status = status;
        }
        if (button) button.hidden = !retry;
    }

    async function verifyPayment() {
        const params = new URLSearchParams(window.location.search);
        const reference = params.get("reference") || params.get("trxref") || "";
        if (!reference) {
            setResult("Payment reference missing", "We could not find a Paystack reference. Check your payment receipt or contact support.", "error", false);
            return;
        }

        setResult("Checking your payment", "We’re securely verifying the transaction with Paystack. Please keep this page open.", "pending", false);
        try {
            const result = await window.LeaseAccomApi.request("/property-payments/verify", {
                method: "POST",
                body: { reference: reference }
            });
            if (result.status === "paid") {
                const property = result.property_title ? ` ${result.property_title} is now marked ${result.availability_status}.` : "";
                setResult("Payment confirmed", `Paystack verified your payment.${property} We’ve notified you and the owner.`, "paid", false);
            } else if (result.status === "refund_pending") {
                setResult("Refund in progress", result.message || "The property is no longer available. A refund is being processed.", "refund_pending", false);
            } else if (result.status === "refunded") {
                setResult("Payment refunded", result.message || "The property was no longer available and your payment has been refunded.", "refunded", false);
            } else {
                setResult("Payment not confirmed yet", result.message || "Paystack has not confirmed this payment. You can safely check again.", "pending", true);
            }
        } catch (error) {
            setResult("We couldn’t verify the payment", error.message || "Please retry in a moment. Do not pay again while verification is pending.", "error", true);
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        const retryButton = document.getElementById("paymentVerifyAgain");
        if (retryButton) retryButton.addEventListener("click", verifyPayment);
        verifyPayment();
    });
})();

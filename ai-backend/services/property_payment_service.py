from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional

from supabase import Client, create_client

from config import settings


class ActivePropertyCheckoutError(RuntimeError):
    """Raised when another non-expired checkout already exists for a listing."""


class PropertyPaymentConflictError(RuntimeError):
    """Raised when the listing or its confirmed price changed before checkout."""


class PropertyPaymentService:
    """Persistence and atomic fulfillment for Paystack property payments."""

    def __init__(self) -> None:
        self.client: Optional[Client] = None
        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            self.client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)

    def _require_client(self) -> Client:
        if not self.client:
            raise RuntimeError("Supabase backend is not configured.")
        return self.client

    def create_intent(
        self,
        tenant_id: str,
        property_id: str,
        reference: str,
        amount_kobo: int,
        purpose: str,
        expires_at: datetime,
    ) -> Dict[str, Any]:
        try:
            response = self._require_client().rpc(
                "create_property_payment_intent",
                {
                    "p_tenant_id": tenant_id,
                    "p_property_id": property_id,
                    "p_reference": reference,
                    "p_amount_kobo": amount_kobo,
                    "p_purpose": purpose,
                    "p_expires_at": expires_at.isoformat(),
                },
            ).execute()
        except Exception as exc:
            if "Another checkout is already in progress" in str(exc):
                raise ActivePropertyCheckoutError(
                    "Another checkout is already in progress for this property. Please try again later."
                ) from exc
            message = str(exc)
            if any(fragment in message.lower() for fragment in (
                "not available",
                "purpose changed",
                "payment amount",
                "cannot pay for their own property",
                "only rental and sale",
            )):
                raise PropertyPaymentConflictError(message) from exc
            raise RuntimeError("Could not create a payment checkout.") from exc
        if not response.data:
            raise RuntimeError("Could not create a payment checkout.")
        return response.data

    def set_authorization_url(self, reference: str, url: str) -> None:
        response = (
            self._require_client()
            .table("property_payments")
            .update({"authorization_url": url, "updated_at": datetime.now(timezone.utc).isoformat()})
            .eq("reference", reference)
            .eq("status", "pending")
            .select("id")
            .execute()
        )
        if not response.data:
            raise RuntimeError("Could not save the Paystack checkout link.")

    def mark_initialization_failed(self, reference: str) -> None:
        self._require_client().table("property_payments").update({
            "status": "failed",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("reference", reference).eq("status", "pending").execute()

    def get_payment(self, reference: str, tenant_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        query = self._require_client().table("property_payments").select("*").eq("reference", reference)
        if tenant_id:
            query = query.eq("tenant_id", tenant_id)
        response = query.maybe_single().execute()
        return response.data

    def get_payment_by_transaction_id(self, transaction_id: int) -> Optional[Dict[str, Any]]:
        response = (
            self._require_client()
            .table("property_payments")
            .select("*")
            .eq("paystack_transaction_id", transaction_id)
            .maybe_single()
            .execute()
        )
        return response.data

    def fulfill(
        self,
        reference: str,
        amount_kobo: int,
        currency: str,
        transaction_id: int,
    ) -> Dict[str, Any]:
        try:
            response = self._require_client().rpc(
                "fulfill_property_payment",
                {
                    "p_reference": reference,
                    "p_amount_kobo": amount_kobo,
                    "p_currency": currency,
                    "p_transaction_id": transaction_id,
                },
            ).execute()
        except Exception as exc:
            raise RuntimeError("Could not record the verified payment.") from exc
        if not response.data:
            raise RuntimeError("Could not record the verified payment.")
        return response.data

    def claim_refund(self, reference: str) -> bool:
        response = (
            self._require_client()
            .table("property_payments")
            .update({
                "refund_requested_at": datetime.now(timezone.utc).isoformat(),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            })
            .eq("reference", reference)
            .eq("status", "refund_pending")
            .is_("refund_requested_at", "null")
            .select("id")
            .execute()
        )
        return bool(response.data)

    def update_refund_result(self, reference: str, outcome: str) -> None:
        payload: Dict[str, Any] = {
            "status": "refunded" if outcome == "refunded" else "refund_pending",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if outcome == "failed":
            payload["refund_requested_at"] = None
        self._require_client().table("property_payments").update(payload).eq(
            "reference", reference
        ).eq("status", "refund_pending").execute()

    def mark_failed(self, reference: str) -> None:
        self._require_client().table("property_payments").update({
            "status": "failed",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("reference", reference).eq("status", "pending").execute()

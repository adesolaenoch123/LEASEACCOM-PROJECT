from __future__ import annotations

from urllib.parse import quote

import httpx

from config import settings


class PaystackService:
    """Server-side Paystack transaction operations."""

    BASE_URL = "https://api.paystack.co"

    @property
    def configured(self) -> bool:
        return bool(settings.PAYSTACK_SECRET_KEY and settings.PAYSTACK_CALLBACK_URL)

    def _headers(self) -> dict[str, str]:
        if not settings.PAYSTACK_SECRET_KEY:
            raise RuntimeError("Paystack is not configured.")
        return {"Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}"}

    async def initialize_transaction(
        self,
        email: str,
        amount_kobo: int,
        reference: str,
        metadata: dict,
    ) -> dict:
        if not self.configured:
            raise RuntimeError("Paystack checkout is not configured.")

        payload = {
            "email": email,
            "amount": amount_kobo,
            "currency": "NGN",
            "reference": reference,
            "callback_url": settings.PAYSTACK_CALLBACK_URL,
            "metadata": metadata,
        }
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.post(
                    f"{self.BASE_URL}/transaction/initialize",
                    headers=self._headers(),
                    json=payload,
                )
                response.raise_for_status()
                result = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise RuntimeError("Paystack could not initialize this payment.") from exc

        data = result.get("data") or {}
        if not result.get("status") or not data.get("authorization_url"):
            raise RuntimeError("Paystack could not initialize this payment.")
        return data

    async def verify_transaction(self, reference: str) -> dict:
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.get(
                    f"{self.BASE_URL}/transaction/verify/{quote(reference, safe='')}",
                    headers=self._headers(),
                )
                response.raise_for_status()
                result = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise RuntimeError("Paystack could not verify this payment.") from exc

        data = result.get("data") or {}
        if not result.get("status") or str(data.get("reference") or "") != reference:
            raise RuntimeError("Paystack returned an invalid payment verification response.")
        return data

    async def refund_transaction(self, transaction_id: int, amount_kobo: int) -> dict:
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.post(
                    f"{self.BASE_URL}/refund",
                    headers=self._headers(),
                    json={
                        "transaction": transaction_id,
                        "amount": amount_kobo,
                    },
                )
                response.raise_for_status()
                result = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise RuntimeError("Paystack could not start the required refund.") from exc

        data = result.get("data") or {}
        if not result.get("status"):
            raise RuntimeError("Paystack could not start the required refund.")
        return data

    def verify_webhook_signature(self, body: bytes, signature: str) -> bool:
        import hashlib
        import hmac

        if not settings.PAYSTACK_SECRET_KEY or not signature:
            return False
        expected = hmac.new(
            settings.PAYSTACK_SECRET_KEY.encode("utf-8"),
            body,
            hashlib.sha512,
        ).hexdigest()
        return hmac.compare_digest(expected, signature)

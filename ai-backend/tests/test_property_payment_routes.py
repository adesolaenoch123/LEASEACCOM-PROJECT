import unittest
from unittest.mock import AsyncMock, PropertyMock, patch

import main
from fastapi import HTTPException


class PropertyPaymentRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_initialize_uses_price_and_only_owner_entered_fees(self):
        property_data = {
            "id": "property-1",
            "owner_id": "owner-1",
            "purpose": "Rent",
            "verification_status": "approved",
            "availability_status": "available",
            "price": 1_000_000,
            "service_charge": 100_000,
            "caution_fee": 10_000,
            "agency_fee": 1_000,
            "legal_fee": 2_000,
            "other_fees": 0,
        }
        with (
            patch.object(main.auth_service, "get_session_user", new=AsyncMock(return_value={
                "id": "tenant-1",
                "email": "tenant@example.com",
                "role": "tenant",
            })),
            patch.object(main.property_service, "get_property", new=AsyncMock(return_value=property_data)),
            patch.object(main.PropertyPaymentService, "create_intent", return_value={"id": "payment-1"}) as create_intent,
            patch.object(main.PropertyPaymentService, "set_authorization_url") as save_checkout,
            patch.object(main.PaystackService, "configured", new_callable=PropertyMock, return_value=True),
            patch.object(main.paystack_service, "initialize_transaction", new=AsyncMock(return_value={
                "authorization_url": "https://checkout.paystack.com/example",
            })) as initialize,
        ):
            result = await main.initialize_property_payment(
                main.PropertyPaymentInitializeRequest(property_id="property-1"),
                "Bearer tenant-token",
            )

        self.assertEqual(result["amount_kobo"], 111_300_000)
        self.assertEqual(result["purpose"], "rent")
        create_intent.assert_called_once()
        initialize.assert_awaited_once()
        self.assertEqual(initialize.call_args.args[1], 111_300_000)
        save_checkout.assert_called_once_with(result["reference"], "https://checkout.paystack.com/example")

    async def test_initialize_rejects_non_tenants_before_creating_checkout(self):
        with (
            patch.object(main.auth_service, "get_session_user", new=AsyncMock(return_value={
                "id": "owner-1",
                "email": "owner@example.com",
                "role": "owner",
            })),
            patch.object(main.PropertyPaymentService, "create_intent") as create_intent,
        ):
            with self.assertRaises(HTTPException) as error:
                await main.initialize_property_payment(
                    main.PropertyPaymentInitializeRequest(property_id="property-1"),
                    "Bearer owner-token",
                )

        self.assertEqual(error.exception.status_code, 403)
        create_intent.assert_not_called()

    async def test_verify_uses_server_verified_paystack_amount_and_fulfillment(self):
        payment = {"reference": "LA-PROP-reference", "tenant_id": "tenant-1"}
        transaction = {
            "id": 12345,
            "reference": "LA-PROP-reference",
            "status": "success",
            "amount": 111_300_000,
            "currency": "NGN",
        }
        with (
            patch.object(main.auth_service, "get_session_user", new=AsyncMock(return_value={
                "id": "tenant-1",
                "role": "tenant",
            })),
            patch.object(main.PropertyPaymentService, "get_payment", return_value=payment),
            patch.object(main.paystack_service, "verify_transaction", new=AsyncMock(return_value=transaction)),
            patch.object(main.PropertyPaymentService, "fulfill", return_value={
                "fulfilled": True,
                "property_id": "property-1",
                "property_title": "Test home",
                "availability_status": "rented",
            }) as fulfill,
        ):
            result = await main.verify_property_payment(
                main.PropertyPaymentVerifyRequest(reference="LA-PROP-reference"),
                "Bearer tenant-token",
            )

        self.assertEqual(result["status"], "paid")
        self.assertEqual(result["availability_status"], "rented")
        fulfill.assert_called_once_with("LA-PROP-reference", 111_300_000, "NGN", 12345)

    async def test_unavailable_property_payment_is_refunded_instead_of_fulfilled(self):
        payment = {
            "reference": "LA-PROP-reference",
            "tenant_id": "tenant-1",
            "amount_kobo": 111_300_000,
        }
        with (
            patch.object(main.auth_service, "get_session_user", new=AsyncMock(return_value={
                "id": "tenant-1",
                "role": "tenant",
            })),
            patch.object(main.PropertyPaymentService, "get_payment", return_value=payment),
            patch.object(main.paystack_service, "verify_transaction", new=AsyncMock(return_value={
                "id": 12345,
                "reference": "LA-PROP-reference",
                "status": "success",
                "amount": 111_300_000,
                "currency": "NGN",
            })),
            patch.object(main.PropertyPaymentService, "fulfill", return_value={
                "fulfilled": False,
                "refund_required": True,
                "tenant_id": "tenant-1",
            }),
            patch.object(main.PropertyPaymentService, "claim_refund", return_value=True),
            patch.object(main.paystack_service, "refund_transaction", new=AsyncMock(return_value={
                "status": "processed",
            })) as refund,
            patch.object(main.PropertyPaymentService, "update_refund_result") as save_refund,
            patch.object(main.notification_service, "create_notification", new=AsyncMock()),
        ):
            result = await main.verify_property_payment(
                main.PropertyPaymentVerifyRequest(reference="LA-PROP-reference"),
                "Bearer tenant-token",
            )

        self.assertEqual(result["status"], "refunded")
        refund.assert_awaited_once_with(12345, 111_300_000)
        save_refund.assert_called_once_with("LA-PROP-reference", "refunded")

    async def test_failed_refund_releases_claim_for_retry(self):
        payment = {
            "reference": "LA-PROP-reference",
            "tenant_id": "tenant-1",
            "amount_kobo": 111_300_000,
        }
        with (
            patch.object(main.auth_service, "get_session_user", new=AsyncMock(return_value={
                "id": "tenant-1",
                "role": "tenant",
            })),
            patch.object(main.PropertyPaymentService, "get_payment", return_value=payment),
            patch.object(main.paystack_service, "verify_transaction", new=AsyncMock(return_value={
                "id": 12345,
                "reference": "LA-PROP-reference",
                "status": "success",
                "amount": 111_300_000,
                "currency": "NGN",
            })),
            patch.object(main.PropertyPaymentService, "fulfill", return_value={
                "fulfilled": False,
                "refund_required": True,
                "tenant_id": "tenant-1",
            }),
            patch.object(main.PropertyPaymentService, "claim_refund", return_value=True),
            patch.object(main.paystack_service, "refund_transaction", new=AsyncMock(
                side_effect=RuntimeError("Paystack unavailable")
            )),
            patch.object(main.PropertyPaymentService, "update_refund_result") as save_refund,
            patch.object(main.notification_service, "create_notification", new=AsyncMock()),
        ):
            result = await main.verify_property_payment(
                main.PropertyPaymentVerifyRequest(reference="LA-PROP-reference"),
                "Bearer tenant-token",
            )

        self.assertEqual(result["status"], "refund_pending")
        save_refund.assert_called_once_with("LA-PROP-reference", "failed")


if __name__ == "__main__":
    unittest.main()

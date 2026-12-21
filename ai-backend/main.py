import asyncio
import json
import logging
import secrets
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, Optional

from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from config import settings
from services.admin_service import AdminService
from services.admin_assistant_service import AdminAssistantService
from services.agreement_service import AgreementService
from services.ai_service import AIService
from services.application_service import ApplicationService
from services.auth_service import AuthService
from services.message_service import MessageService
from services.notification_service import NotificationService
from services.paystack_service import PaystackService
from services.property_service import PropertyService
from services.property_payment_service import (
    ActivePropertyCheckoutError,
    PropertyPaymentConflictError,
    PropertyPaymentService,
)
from services.viewing_service import ViewingService

app = FastAPI(
    title="LeaseAccom Backend",
    version="0.1.0",
    description="Main backend foundation for LeaseAccom property operations, user access, AI workflows, and future admin tools.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ai_service = AIService()
auth_service = AuthService()
property_service = PropertyService()
admin_service = AdminService()
admin_assistant_service = AdminAssistantService()
application_service = ApplicationService()
viewing_service = ViewingService()
agreement_service = AgreementService()
notification_service = NotificationService()
message_service = MessageService()
paystack_service = PaystackService()
property_payment_service = PropertyPaymentService()
logger = logging.getLogger(__name__)


async def _notify_user(user_id: str, title: str, message: str, link: str) -> None:
    try:
        await notification_service.create_notification({
            "user_id": user_id,
            "title": title,
            "message": message,
            "type": "info",
            "link": link,
            "read": False,
        })
    except Exception:
        logger.exception("Unable to create a LeaseAccom notification.")


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    conversation_id: str | None = Field(default=None, description="Optional conversation identifier.")


class PropertyCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    city: str = Field(..., min_length=1, max_length=200)
    type: str = Field(..., min_length=1, max_length=50)
    price: float = Field(..., gt=0)
    bedrooms: int | None = None
    bathrooms: int | None = None
    description: str | None = None


class PropertyUpdateRequest(BaseModel):
    title: str | None = None
    city: str | None = None
    type: str | None = None
    price: float | None = None
    bedrooms: int | None = None
    bathrooms: int | None = None
    description: str | None = None


class PropertyVerificationUpdateRequest(BaseModel):
    verification_status: str = Field(..., pattern="^(pending|approved|rejected)$")


class ApplicationCreateRequest(BaseModel):
    property_id: str = Field(..., min_length=1)
    applicant_name: str = Field(..., min_length=1, max_length=150)
    applicant_phone: str = Field(..., min_length=1, max_length=40)
    move_in_date: str = Field(..., min_length=1, max_length=40)
    occupants: int = Field(default=1, gt=0)
    stay_length: str | None = Field(default=None, max_length=40)
    income_range: str | None = Field(default=None, max_length=80)
    message: str | None = Field(default=None, max_length=2000)
    employment_status: str | None = None
    monthly_income: float | None = None


class ApplicationUpdateRequest(BaseModel):
    status: str = Field(..., pattern="^(under_review|accepted|rejected)$")


class ViewingRequestCreateRequest(BaseModel):
    property_id: str = Field(..., min_length=1)
    preferred_date: str | None = None
    preferred_time: str | None = None
    notes: str | None = Field(default=None, max_length=2000)


class ViewingStatusUpdateRequest(BaseModel):
    status: str = Field(..., pattern="^(accepted|declined|completed|cancelled)$")
    scheduled_date: date | None = None
    scheduled_time: str | None = Field(default=None, max_length=80)


class AgreementCreateRequest(BaseModel):
    application_id: str = Field(..., min_length=1)
    term_months: int = Field(default=12, gt=0)
    deposit_amount: float | None = None
    start_date: str | None = None
    notes: str | None = Field(default=None, max_length=4000)


class NotificationCreateRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1, max_length=200)
    message: str = Field(..., min_length=1, max_length=1000)
    type: str = Field(default="info")
    link: str | None = None
    read: bool = False


class PropertyPaymentInitializeRequest(BaseModel):
    property_id: str = Field(..., min_length=1, max_length=100)


class PropertyPaymentVerifyRequest(BaseModel):
    reference: str = Field(..., min_length=12, max_length=100)


class ConversationCreateRequest(BaseModel):
    property_id: str = Field(..., min_length=1)


class ConversationFromRequestCreateRequest(BaseModel):
    request_type: str = Field(..., pattern="^(viewing|application)$")
    request_id: str = Field(..., min_length=1)


class MessageCreateRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=4000)


def _property_payment_total(property_data: Dict[str, Any]) -> tuple[str, int]:
    raw_purpose = str(property_data.get("purpose") or "").strip().lower()
    if raw_purpose in {"rent", "rental"}:
        purpose = "rent"
    elif raw_purpose in {"sale", "buy", "purchase", "for sale"}:
        purpose = "sale"
    else:
        raise HTTPException(status_code=409, detail="Only rental and sale listings can be paid online.")

    fields = (
        ("price",),
        ("service_charge", "serviceCharge"),
        ("caution_fee", "cautionFee"),
        ("agency_fee", "agencyFee"),
        ("legal_fee", "legalFee"),
        ("other_fees", "otherFees"),
    )
    total = Decimal("0")
    try:
        for aliases in fields:
            value = next((property_data.get(key) for key in aliases if property_data.get(key) is not None), 0)
            amount = Decimal(str(value))
            if not amount.is_finite() or amount < 0:
                raise InvalidOperation
            total += amount
        total = total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise HTTPException(status_code=409, detail="This property has invalid pricing or fee details.") from exc

    amount_kobo = int(total * 100)
    if amount_kobo <= 0 or amount_kobo > 9_000_000_000_000_000:
        raise HTTPException(status_code=409, detail="This property has an invalid payment total.")
    return purpose, amount_kobo


@app.get("/")
async def root() -> dict:
    return {
        "status": "ok",
        "service": "leaseaccom-backend",
        "environment": settings.APP_ENV,
    }


@app.get("/health")
async def health() -> dict:
    return {
        "status": "ok",
        "service": "leaseaccom-backend",
        "environment": settings.APP_ENV,
    }


@app.get("/me")
async def me(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    return {"user": user}


@app.get("/properties")
async def list_properties(
    city: str | None = Query(default=None),
    type: str | None = Query(default=None, alias="type"),
    max_price: float | None = Query(default=None),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    filters: Dict[str, Any] = {}
    if city:
        filters["city"] = city
    if type:
        filters["type"] = type
    if max_price is not None:
        filters["max_price"] = max_price

    results = await property_service.list_properties(filters)
    return {"properties": results, "count": len(results)}


@app.get("/properties/{property_id}")
async def get_property(property_id: str, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    property_data = await property_service.get_property(property_id)
    if not property_data:
        raise HTTPException(status_code=404, detail="Property not found.")

    return {"property": property_data}


@app.post("/properties")
async def create_property(
    payload: PropertyCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Owner or admin access required.")

    try:
        property_data = await property_service.create_property(payload.model_dump(exclude_none=True), user["id"])
        return {"property": property_data, "message": "Property created successfully."}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to create property.") from exc


@app.patch("/properties/{property_id}")
async def update_property(
    property_id: str,
    payload: PropertyUpdateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Owner or admin access required.")

    try:
        updated = await property_service.update_property(
            property_id, payload.model_dump(exclude_none=True), user["id"], user["role"]
        )
        return {"property": updated, "message": "Property updated successfully."}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to update property.") from exc


@app.post("/properties/{property_id}/relist")
async def relist_property(
    property_id: str,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "owner":
        raise HTTPException(status_code=403, detail="Owner access required.")

    try:
        property_data = await property_service.get_property(property_id)
        if not property_data:
            raise HTTPException(status_code=404, detail="Property not found.")
        if str(property_data.get("owner_id") or "") != str(user["id"]):
            raise HTTPException(status_code=403, detail="You can only relist your own property.")
        if str(property_data.get("availability_status") or "") not in {"rented", "sold"}:
            raise HTTPException(status_code=409, detail="Only a paid property can be relisted.")

        updated = await property_service.update_property(
            property_id,
            {
                "availability_status": "available",
                "verification_status": "pending",
                "listing_status": "pending",
            },
            user["id"],
            "owner",
        )
        await _notify_user(
            str(user["id"]),
            "Relisting sent for review",
            "Your property is pending review and will become public after approval.",
            "owner-dashboard.html",
        )
        return {"property": updated, "message": "Property relisting submitted for review."}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        logger.exception("Unable to relist property.")
        raise HTTPException(status_code=500, detail="Unable to relist property.") from exc


@app.patch("/admin/properties/{property_id}/verification")
async def update_property_verification(
    property_id: str,
    payload: PropertyVerificationUpdateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")

    try:
        updated = await property_service.update_property(
            property_id, payload.model_dump(), user["id"], user["role"]
        )
        return {"property": updated, "message": "Property verification updated."}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to update property verification.") from exc


@app.get("/admin/summary")
async def admin_summary(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")

    summary = await admin_service.get_summary()
    return summary


@app.get("/admin/properties")
async def admin_properties(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")

    properties = await admin_service.list_properties()
    return {"properties": properties, "count": len(properties)}


@app.get("/applications")
async def list_applications(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    apps = await application_service.list_applications(user["id"], user["role"])
    return {"applications": apps, "count": len(apps)}


@app.get("/applications/{application_id}")
async def get_application(application_id: str, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    app_data = await application_service.get_application(application_id, user["id"], user["role"])
    if not app_data:
        raise HTTPException(status_code=404, detail="Application not found.")

    return {"application": app_data}


@app.post("/applications")
async def create_application(
    payload: ApplicationCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "tenant":
        raise HTTPException(status_code=403, detail="Tenant access required.")

    try:
        if property_service.client is None:
            raise RuntimeError("Supabase backend is not configured.")
        property_data = await property_service.get_property(payload.property_id)
        if not property_data:
            raise HTTPException(status_code=404, detail="Property not found.")
        if str(property_data.get("verification_status", "")).lower() != "approved":
            raise HTTPException(status_code=409, detail="This property is not available for applications.")
        owner_id = property_data.get("owner_id")
        if not owner_id:
            raise HTTPException(status_code=409, detail="Property owner is not configured.")

        application_payload = payload.model_dump(exclude_none=True)
        application_payload.update({
            "applicant_email": user.get("email"),
            "property_title": property_data.get("title", "Property"),
            "property_image": property_data.get("image", ""),
            "property_location": property_data.get("location") or property_data.get("city", "Nigeria"),
            "property_price": property_data.get("price"),
            "property_period": property_data.get("period", "year"),
            "owner_name": property_data.get("owner_name", "Property Owner"),
        })

        application = await application_service.create_application(
            application_payload, user["id"], str(owner_id)
        )
        await _notify_user(
            str(owner_id),
            "New rental application",
            f"{payload.applicant_name} applied for {property_data.get('title', 'your property')}.",
            "owner-applications.html",
        )
        return {"application": application, "message": "Application submitted successfully."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to submit application.") from exc


@app.patch("/applications/{application_id}")
async def update_application(
    application_id: str,
    payload: ApplicationUpdateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Owner or admin access required.")

    try:
        application = await application_service.update_application(
            application_id, payload.model_dump(), user["id"], user["role"]
        )
        if not application:
            raise HTTPException(status_code=404, detail="Application not found.")
        tenant_id = application.get("tenant_id")
        if tenant_id:
            await _notify_user(
                str(tenant_id),
                "Application status updated",
                f"Your application status is now {payload.status.replace('_', ' ')}.",
                "tenant-dashboard.html",
            )
        return {"application": application, "message": "Application status updated."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to update application.") from exc


@app.get("/viewing-requests")
async def list_viewing_requests(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    viewings = await viewing_service.list_viewings(user["id"], user["role"])
    return {"viewing_requests": viewings, "count": len(viewings)}


@app.get("/viewing-requests/{viewing_id}")
async def get_viewing_request(viewing_id: str, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    viewing = await viewing_service.get_viewing(viewing_id, user["id"], user["role"])
    if not viewing:
        raise HTTPException(status_code=404, detail="Viewing request not found.")

    return {"viewing_request": viewing}


@app.post("/viewing-requests")
async def create_viewing_request(
    payload: ViewingRequestCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "tenant":
        raise HTTPException(status_code=403, detail="Tenant access required.")

    try:
        if property_service.client is None:
            raise RuntimeError("Supabase backend is not configured.")

        property_data = await property_service.get_property(payload.property_id)
        if not property_data:
            raise HTTPException(status_code=404, detail="Property not found.")
        if str(property_data.get("verification_status", "")).lower() != "approved":
            raise HTTPException(status_code=409, detail="This property is not available for viewing requests.")

        owner_id = property_data.get("owner_id")
        if not owner_id:
            raise HTTPException(status_code=409, detail="Property owner is not configured.")

        viewing = await viewing_service.create_viewing(
            {
                **payload.model_dump(exclude_none=True),
                "tenant_email": user.get("email"),
            },
            user["id"],
            str(owner_id),
        )
        await _notify_user(
            str(owner_id),
            "New viewing request",
            f"A tenant requested a viewing for {property_data.get('title', 'your property')}.",
            "owner-viewings.html",
        )
        return {"viewing_request": viewing, "message": "Viewing request created successfully."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to create viewing request.") from exc


@app.patch("/viewing-requests/{viewing_id}")
async def update_viewing_request(
    viewing_id: str,
    payload: ViewingStatusUpdateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Owner or admin access required.")
    if payload.status == "accepted":
        if not payload.scheduled_date or not payload.scheduled_time:
            raise HTTPException(
                status_code=422,
                detail="Choose a confirmed viewing date and time before accepting.",
            )
        if payload.scheduled_date < date.today():
            raise HTTPException(status_code=422, detail="The viewing date cannot be in the past.")

    try:
        viewing = await viewing_service.update_viewing(
            viewing_id,
            payload.model_dump(mode="json", exclude_unset=True),
            user["id"],
            user["role"],
        )
        if not viewing:
            raise HTTPException(status_code=404, detail="Viewing request not found.")
        tenant_id = viewing.get("tenant_id")
        if tenant_id:
            await _notify_user(
                str(tenant_id),
                "Viewing request updated",
                (
                    f"Your viewing request was scheduled for {payload.scheduled_date} at {payload.scheduled_time}."
                    if payload.scheduled_date and payload.scheduled_time
                    else f"Your viewing request was {payload.status}."
                ),
                "viewing-requests.html",
            )
        return {"viewing_request": viewing, "message": "Viewing request status updated."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to update viewing request.") from exc


@app.get("/agreements")
async def list_agreements(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    agreements = await agreement_service.list_agreements(user["id"], user["role"])
    return {"agreements": agreements, "count": len(agreements)}


@app.get("/agreements/{agreement_id}")
async def get_agreement(agreement_id: str, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    agreement = await agreement_service.get_agreement(agreement_id, user["id"], user["role"])
    if not agreement:
        raise HTTPException(status_code=404, detail="Agreement not found.")

    return {"agreement": agreement}


@app.post("/agreements")
async def create_agreement(
    payload: AgreementCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "tenant", "admin"}:
        raise HTTPException(status_code=403, detail="Agreement participant access required.")

    try:
        application = await application_service.get_application(
            payload.application_id, user["id"], user["role"]
        )
        if not application:
            raise HTTPException(status_code=404, detail="Application not found.")
        if application.get("status") != "accepted":
            raise HTTPException(status_code=409, detail="The application must be accepted before creating an agreement.")

        owner_id = str(application.get("owner_id") or "")
        tenant_id = str(application.get("tenant_id") or "")
        property_id = str(application.get("property_id") or "")
        monthly_rent = application.get("property_price")
        if not owner_id or not tenant_id or not property_id or not monthly_rent:
            raise HTTPException(status_code=409, detail="The accepted application is missing agreement details.")

        agreement_payload = {
            "application_id": payload.application_id,
            "property_id": property_id,
            "title": f"Rental agreement: {application.get('property_title') or 'Property'}",
            "term_months": payload.term_months,
            "monthly_rent": monthly_rent,
            "property_period": application.get("property_period") or "year",
            "deposit_amount": payload.deposit_amount,
            "start_date": payload.start_date or application.get("move_in_date"),
            "notes": payload.notes,
        }
        agreement = await agreement_service.create_agreement(
            {key: value for key, value in agreement_payload.items() if value is not None},
            tenant_id,
            owner_id,
        )
        return {"agreement": agreement, "message": "Agreement created successfully."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to create agreement.") from exc


@app.patch("/agreements/{agreement_id}/sign")
async def sign_agreement(
    agreement_id: str,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"owner", "tenant"}:
        raise HTTPException(status_code=403, detail="Agreement participant access required.")

    try:
        agreement = await agreement_service.sign_agreement(
            agreement_id, user["id"], user["role"]
        )
        if not agreement:
            raise HTTPException(status_code=404, detail="Agreement not found.")

        recipient_id = agreement.get("tenant_id") if user["role"] == "owner" else agreement.get("owner_id")
        if recipient_id:
            await _notify_user(
                str(recipient_id),
                "Rental agreement updated",
                "The other party has agreed to the rental agreement.",
                f"rental-agreement.html?applicationId={agreement.get('application_id', '')}",
            )
        return {"agreement": agreement, "message": "Agreement signature recorded."}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to sign agreement.") from exc


async def _finish_property_payment(reference: str, tenant_id: Optional[str] = None) -> dict:
    payment = property_payment_service.get_payment(reference, tenant_id)
    if not payment:
        raise HTTPException(status_code=404, detail="Payment reference not found.")

    try:
        transaction = await paystack_service.verify_transaction(reference)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    provider_status = str(transaction.get("status") or "").lower()
    if provider_status != "success":
        if provider_status in {"failed", "abandoned", "reversed"}:
            property_payment_service.mark_failed(reference)
        return {
            "status": provider_status or "pending",
            "message": "Paystack has not confirmed this payment yet.",
            "reference": reference,
        }

    try:
        transaction_id = int(transaction["id"])
        amount_kobo = int(transaction["amount"])
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Paystack verification data is incomplete.") from exc

    result = property_payment_service.fulfill(
        reference,
        amount_kobo,
        str(transaction.get("currency") or ""),
        transaction_id,
    )
    if result.get("refund_required"):
        refund_completed = False
        try:
            if property_payment_service.claim_refund(reference):
                refund_result = await paystack_service.refund_transaction(transaction_id, amount_kobo)
                refund_status = str(refund_result.get("status") or "").lower()
                refund_completed = refund_status in {"processed", "success", "completed"}
                if refund_completed:
                    property_payment_service.update_refund_result(reference, "refunded")
                elif refund_status in {"failed", "rejected"}:
                    property_payment_service.update_refund_result(reference, "failed")
        except Exception:
            logger.exception("A verified property payment needs a refund but Paystack could not process it.")
            try:
                property_payment_service.update_refund_result(reference, "failed")
            except Exception:
                logger.exception("Unable to release the property payment refund claim for retry.")

        message = (
            "The payment could not be applied and has been refunded."
            if refund_completed
            else "The payment could not be applied. A refund is being processed; contact support if it does not arrive."
        )
        try:
            await notification_service.create_notification({
                "user_id": result["tenant_id"],
                "title": "Payment refund update",
                "message": message,
                "type": "warning",
                "link": "tenant-payments.html",
                "read": False,
            })
        except Exception:
            logger.exception("Unable to notify a tenant about a property payment refund.")
        return {
            "status": "refunded" if refund_completed else "refund_pending",
            "message": message,
            "reference": reference,
        }

    return {
        "status": "paid",
        "message": "Payment verified. The property is no longer available to other tenants.",
        "reference": reference,
        "property_id": result.get("property_id"),
        "property_title": result.get("property_title"),
        "availability_status": result.get("availability_status"),
    }


@app.post("/property-payments/initialize")
async def initialize_property_payment(
    payload: PropertyPaymentInitializeRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "tenant":
        raise HTTPException(status_code=403, detail="Tenant access required.")
    if not user.get("email"):
        raise HTTPException(status_code=409, detail="A verified account email is required for Paystack checkout.")
    if not paystack_service.configured:
        raise HTTPException(status_code=503, detail="Property payments are not configured yet.")

    try:
        property_data = await property_service.get_property(payload.property_id)
    except Exception as exc:
        logger.exception("Unable to load property for payment initialization.")
        raise HTTPException(status_code=503, detail="Unable to load this property for payment.") from exc
    if not property_data:
        raise HTTPException(status_code=404, detail="Property not found.")
    if str(property_data.get("verification_status") or "").lower() != "approved":
        raise HTTPException(status_code=409, detail="This property is not approved for payment.")
    if str(property_data.get("availability_status") or "available").lower() != "available":
        raise HTTPException(status_code=409, detail="This property is no longer available.")
    owner_id = str(property_data.get("owner_id") or "")
    if not owner_id:
        raise HTTPException(status_code=409, detail="The property owner is not configured.")
    if owner_id == str(user["id"]):
        raise HTTPException(status_code=403, detail="You cannot pay for your own property.")

    purpose, amount_kobo = _property_payment_total(property_data)
    reference = "LA-PROP-" + secrets.token_hex(16)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=20)

    try:
        intent = property_payment_service.create_intent(
            str(user["id"]),
            str(property_data["id"]),
            reference,
            amount_kobo,
            purpose,
            expires_at,
        )
    except ActivePropertyCheckoutError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except PropertyPaymentConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RuntimeError as exc:
        logger.exception("Unable to create a property payment intent.")
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    try:
        checkout = await paystack_service.initialize_transaction(
            str(user["email"]),
            amount_kobo,
            reference,
            {
                "payment_id": str(intent.get("id") or ""),
                "property_id": str(property_data["id"]),
                "tenant_id": str(user["id"]),
                "purpose": purpose,
            },
        )
        property_payment_service.set_authorization_url(reference, str(checkout["authorization_url"]))
    except Exception as exc:
        try:
            property_payment_service.mark_initialization_failed(reference)
        except Exception:
            logger.exception("Unable to mark the failed property checkout initialization.")
        logger.exception("Unable to initialize Paystack property checkout.")
        raise HTTPException(
            status_code=502,
            detail="Unable to prepare Paystack checkout. Please try again.",
        ) from exc

    return {
        "reference": reference,
        "authorization_url": checkout["authorization_url"],
        "amount_kobo": amount_kobo,
        "amount_naira": amount_kobo / 100,
        "currency": "NGN",
        "purpose": purpose,
        "expires_at": expires_at.isoformat(),
    }


@app.post("/property-payments/verify")
async def verify_property_payment(
    payload: PropertyPaymentVerifyRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "tenant":
        raise HTTPException(status_code=403, detail="Tenant access required.")
    return await _finish_property_payment(payload.reference, str(user["id"]))


@app.post("/webhooks/paystack")
async def paystack_webhook(
    request: Request,
    signature: Optional[str] = Header(default=None, alias="x-paystack-signature"),
) -> dict:
    body = await request.body()
    if not paystack_service.verify_webhook_signature(body, signature or ""):
        raise HTTPException(status_code=401, detail="Invalid Paystack webhook signature.")
    try:
        event = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid webhook payload.") from exc

    if not isinstance(event, dict):
        return {"received": True}
    data = event.get("data")
    if not isinstance(data, dict):
        return {"received": True}
    if event.get("event") in {"refund.processed", "refund.failed"}:
        transaction = data.get("transaction")
        transaction_id = transaction.get("id") if isinstance(transaction, dict) else transaction
        if transaction_id is None:
            transaction_id = data.get("transaction_id")
        payment = None
        try:
            if transaction_id is not None:
                payment = property_payment_service.get_payment_by_transaction_id(int(transaction_id))
            if not payment and data.get("transaction_reference"):
                payment = property_payment_service.get_payment(str(data["transaction_reference"]))
        except (TypeError, ValueError):
            payment = None
        if payment:
            outcome = "refunded" if event["event"] == "refund.processed" else "failed"
            property_payment_service.update_refund_result(payment["reference"], outcome)
            await _notify_user(
                str(payment["tenant_id"]),
                "Payment refund completed" if outcome == "refunded" else "Refund needs attention",
                "Your property payment refund has been completed."
                if outcome == "refunded"
                else "Paystack could not complete the refund automatically. Support has been notified.",
                "tenant-payments.html",
            )
        return {"received": True}

    if event.get("event") != "charge.success":
        return {"received": True}
    reference = str(data.get("reference") or "")
    if not reference:
        raise HTTPException(status_code=400, detail="Webhook payment reference is missing.")
    if not property_payment_service.get_payment(reference):
        return {"received": True}

    await _finish_property_payment(reference)
    return {"received": True}


@app.get("/notifications")
async def list_notifications(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    notifications = await notification_service.list_notifications(user["id"])
    return {"notifications": notifications, "count": len(notifications)}


@app.post("/notifications")
async def create_notification(
    payload: NotificationCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")

    try:
        notification = await notification_service.create_notification(payload.model_dump(exclude_none=True))
        return {"notification": notification, "message": "Notification created successfully."}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to create notification.") from exc


@app.patch("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")

    try:
        notification = await notification_service.mark_read(notification_id, user["id"])
        return {"notification": notification, "message": "Notification marked as read."}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to update notification.") from exc


@app.get("/conversations")
async def list_conversations(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"tenant", "owner"}:
        raise HTTPException(status_code=403, detail="Tenant or owner access required.")

    conversations = await message_service.list_conversations(user["id"], user["role"])
    return {"conversations": conversations, "count": len(conversations)}


@app.post("/conversations")
async def create_conversation(
    payload: ConversationCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "tenant":
        raise HTTPException(status_code=403, detail="Only tenants can start a property conversation.")

    if not property_service.client:
        raise HTTPException(status_code=503, detail="Supabase backend is not configured.")

    try:
        property_data = await property_service.get_property(payload.property_id)
        if not property_data:
            raise HTTPException(status_code=404, detail="Property not found.")

        listing_status = str(property_data.get("listing_status") or "").lower()
        verification_status = str(property_data.get("verification_status") or "").lower()
        if listing_status != "live" and verification_status != "approved":
            raise HTTPException(status_code=409, detail="The property is not available for messaging.")

        owner_id = str(property_data.get("owner_id") or "")
        if not owner_id or owner_id == str(user["id"]):
            raise HTTPException(status_code=409, detail="A conversation cannot be started for this property.")

        conversation = await message_service.get_or_create_conversation(
            payload.property_id,
            str(user["id"]),
            owner_id,
        )
        return {"conversation": conversation}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to start conversation.") from exc


@app.post("/conversations/from-request")
async def create_conversation_from_request(
    payload: ConversationFromRequestCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "owner":
        raise HTTPException(status_code=403, detail="Owner access required.")
    if not message_service.client:
        raise HTTPException(status_code=503, detail="Supabase backend is not configured.")

    if payload.request_type == "viewing":
        request_record = await viewing_service.get_viewing(
            payload.request_id, user["id"], "owner"
        )
    else:
        request_record = await application_service.get_application(
            payload.request_id, user["id"], "owner"
        )
    if not request_record:
        raise HTTPException(status_code=404, detail="Request not found.")
    if str(request_record.get("owner_id") or "") != str(user["id"]):
        raise HTTPException(status_code=404, detail="Request not found.")

    property_id = request_record.get("property_id")
    tenant_id = request_record.get("tenant_id")
    if not property_id or not tenant_id:
        raise HTTPException(status_code=409, detail="Request is missing conversation details.")

    try:
        conversation = await message_service.get_or_create_conversation(
            str(property_id), str(tenant_id), str(user["id"])
        )
        return {"conversation": conversation}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to start conversation.") from exc


@app.get("/conversations/{conversation_id}/messages")
async def list_conversation_messages(
    conversation_id: str,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"tenant", "owner"}:
        raise HTTPException(status_code=403, detail="Tenant or owner access required.")

    conversation = await message_service.get_conversation(conversation_id, user["id"], user["role"])
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    messages = await message_service.list_messages(conversation_id)
    return {"messages": messages, "count": len(messages)}


@app.post("/conversations/{conversation_id}/messages")
async def create_conversation_message(
    conversation_id: str,
    payload: MessageCreateRequest,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") not in {"tenant", "owner"}:
        raise HTTPException(status_code=403, detail="Tenant or owner access required.")

    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=422, detail="Message cannot be empty.")

    try:
        result = await message_service.create_message(
            conversation_id,
            user["id"],
            user["role"],
            body,
        )
        if not result:
            raise HTTPException(status_code=404, detail="Conversation not found.")

        recipient_id = result["conversation"]["owner_id"]
        if user["role"] == "owner":
            recipient_id = result["conversation"]["tenant_id"]
        await _notify_user(
            str(recipient_id),
            "New message",
            body[:180],
            "owner-messages.html" if user["role"] == "tenant" else "messages.html",
        )
        return {"message": result["message"]}
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Unable to send message.") from exc




class AdminAssistantRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)


class AdminAssistantConfirmRequest(BaseModel):
    operation: str
    record_ids: list[str] = Field(..., min_length=1, max_length=100)
    status: str
    instruction: str | None = Field(default=None, max_length=4000)
    confirmed: bool = False


class AdminWorkflowRuleRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    rule_type: str = Field(..., pattern="^(overdue_reminder|suspicious_activity|daily_report|weekly_report)$")
    conditions: dict[str, Any] = Field(default_factory=dict)
    enabled: bool = True




async def _admin_workflow_loop() -> None:
    while True:
        try:
            admin_assistant_service.evaluate_workflows()
        except Exception:
            logger.exception("Admin AI workflow evaluation failed.")
        await asyncio.sleep(900)


@app.on_event("startup")
async def start_admin_workflow_loop() -> None:
    asyncio.create_task(_admin_workflow_loop())

@app.post("/admin/assistant/chat")
async def admin_assistant_chat(request: AdminAssistantRequest, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    try:
        return await admin_assistant_service.respond(request.message)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Admin assistant request failed.")
        raise HTTPException(status_code=500, detail="Unable to process the admin assistant request.") from exc


@app.post("/admin/assistant/confirm")
async def admin_assistant_confirm(request: AdminAssistantConfirmRequest, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    try:
        return admin_assistant_service.confirm(request.model_dump(), user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/admin/assistant/workflows")
async def admin_assistant_workflows(authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return {"rules": admin_assistant_service.workflow_rules()}


@app.post("/admin/assistant/workflows")
async def admin_assistant_create_workflow(request: AdminWorkflowRuleRequest, authorization: Optional[str] = Header(default=None, alias="Authorization")) -> dict:
    user = await auth_service.get_session_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    try:
        rule = admin_assistant_service.create_rule(request.model_dump(), user["id"])
        return {"rule": rule, "message": "Rule saved. A scheduler is required to run it automatically."}
    except Exception as exc:
        logger.exception("Could not create assistant workflow rule.")
        raise HTTPException(status_code=503, detail="Unable to save workflow rule. Apply the admin assistant migration first.") from exc

@app.post("/chat")
async def chat(request: ChatRequest) -> dict:
    try:
        response = await ai_service.generate_response(
            message=request.message,
            conversation_id=request.conversation_id,
        )

        return {
            "response": response,
            "conversation_id": request.conversation_id or "new",
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # pragma: no cover - defensive backend catch
        raise HTTPException(
            status_code=500,
            detail="Unable to process the chat request right now.",
        ) from exc

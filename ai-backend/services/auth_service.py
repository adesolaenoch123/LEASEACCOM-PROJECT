from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from supabase import Client, create_client

from config import settings

logger = logging.getLogger(__name__)


class AuthService:
    """Server-side authentication support for verifying signed-in users."""

    DEMO_USERS = {
        "demo-tenant-token": {"id": "demo-tenant", "email": "tenant@leaseaccom.local", "role": "tenant"},
        "demo-owner-token": {"id": "demo-owner", "email": "owner@leaseaccom.local", "role": "owner"},
        "demo-admin-token": {"id": "demo-admin", "email": "admin@leaseaccom.local", "role": "admin"},
    }

    def __init__(self) -> None:
        self.client: Optional[Client] = None
        self.profile_client: Optional[Client] = None

        if settings.SUPABASE_URL and settings.SUPABASE_ANON_KEY:
            self.client = create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            self.profile_client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)

    @classmethod
    def _demo_user(cls, token: str) -> Optional[Dict[str, str]]:
        if not settings.ALLOW_DEMO_AUTH:
            return None
        return cls.DEMO_USERS.get(token)

    async def get_session_user(self, authorization: Optional[str]) -> Optional[Dict[str, Any]]:
        if not authorization:
            return None

        scheme, _, token = authorization.strip().partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            return None
        token = token.strip()

        if self.client is None:
            return self._demo_user(token)

        try:
            user_response = self.client.auth.get_user(token)
            user = user_response.user
            if not user:
                return None
        except Exception:
            return None

        app_metadata = getattr(user, "app_metadata", None) or {}
        if self.profile_client is None:
            logger.error("Supabase profile client is unavailable; refusing authenticated access.")
            return None

        try:
            response = (
                self.profile_client.table("profiles")
                .select("account_type, account_status")
                .eq("id", user.id)
                .maybe_single()
                .execute()
            )
            profile = response.data
        except Exception:
            logger.exception("Unable to verify the authenticated user's account status.")
            return None

        if not isinstance(profile, dict):
            return None

        account_status = profile.get("account_status")
        if not isinstance(account_status, str) or account_status.strip().lower() != "active":
            return None

        role = "admin" if app_metadata.get("role") == "admin" else "user"
        if role != "admin" and profile.get("account_type") in {"tenant", "owner", "admin"}:
            role = profile["account_type"]

        return {"id": user.id, "email": user.email, "role": role}

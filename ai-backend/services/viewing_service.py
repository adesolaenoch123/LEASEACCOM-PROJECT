from __future__ import annotations

from typing import Any, Dict, List, Optional

from supabase import Client, create_client

from config import settings


class ViewingService:
    """Viewing requests for properties."""

    def __init__(self) -> None:
        self.client: Optional[Client] = None

        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            self.client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)

    async def list_viewings(self, user_id: str, role: str) -> List[Dict[str, Any]]:
        if not self.client:
            return []

        query = self.client.table("viewings").select(
            "*,property:properties(title,location,city)"
        )
        if role == "tenant":
            query = query.eq("tenant_id", user_id)
        elif role == "owner":
            query = query.eq("owner_id", user_id)
        elif role != "admin":
            query = query.eq("tenant_id", user_id)

        response = query.order("created_at", desc=True).execute()
        viewings = response.data or []
        tenant_ids = list({
            str(viewing["tenant_id"])
            for viewing in viewings
            if viewing.get("tenant_id")
        })
        profiles = []
        if tenant_ids:
            profile_response = (
                self.client.table("profiles")
                .select("id,full_name,phone,city,state")
                .in_("id", tenant_ids)
                .execute()
            )
            profiles = profile_response.data or []

        profiles_by_id = {str(profile["id"]): profile for profile in profiles}
        for viewing in viewings:
            profile = profiles_by_id.get(str(viewing.get("tenant_id")), {})
            viewing["tenant_name"] = viewing.get("tenant_name") or profile.get("full_name")
            viewing["tenant_phone"] = viewing.get("tenant_phone") or profile.get("phone")
            viewing["tenant_city"] = viewing.get("tenant_city") or profile.get("city")
            viewing["tenant_state"] = viewing.get("tenant_state") or profile.get("state")
        return viewings

    async def get_viewing(self, viewing_id: str, user_id: str, role: str) -> Optional[Dict[str, Any]]:
        if not self.client:
            return None

        try:
            query = self.client.table("viewings").select("*").eq("id", viewing_id)
            if role == "tenant":
                query = query.eq("tenant_id", user_id)
            elif role == "owner":
                query = query.eq("owner_id", user_id)
            response = query.single().execute()
            return response.data
        except Exception:
            return None

    async def create_viewing(self, payload: Dict[str, Any], tenant_id: str, owner_id: str) -> Dict[str, Any]:
        if not self.client:
            raise RuntimeError("Supabase backend is not configured.")

        data = {
            "tenant_id": tenant_id,
            "owner_id": owner_id,
            "status": "requested",
            **payload,
        }
        profile_response = (
            self.client.table("profiles")
            .select("full_name,phone,city,state")
            .eq("id", tenant_id)
            .limit(1)
            .execute()
        )
        if profile_response.error:
            raise RuntimeError("Unable to load the tenant profile.")
        profiles = profile_response.data or []
        if not profiles:
            raise RuntimeError("Tenant profile not found.")
        profile = profiles[0]
        data.update({
            "tenant_name": profile.get("full_name"),
            "tenant_phone": profile.get("phone"),
            "tenant_city": profile.get("city"),
            "tenant_state": profile.get("state"),
        })
        response = self.client.table("viewings").insert(data).execute()
        return response.data[0] if response.data else data

    async def update_viewing(
        self, viewing_id: str, payload: Dict[str, Any], user_id: str, role: str
    ) -> Optional[Dict[str, Any]]:
        if not self.client:
            raise RuntimeError("Supabase backend is not configured.")

        query = self.client.table("viewings").update(payload).eq("id", viewing_id)
        if role == "owner":
            query = query.eq("owner_id", user_id)
        response = query.select("*").execute()
        return response.data[0] if response.data else None

import unittest
from types import SimpleNamespace

from services.viewing_service import ViewingService


class FakeQuery:
    def __init__(self, rows):
        self.rows = rows
        self.error = None

    def select(self, *_args):
        return self

    def eq(self, *_args):
        return self

    def in_(self, *_args):
        return self

    def limit(self, *_args):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def insert(self, row):
        self.rows = [row]
        return self

    def execute(self):
        return SimpleNamespace(data=self.rows, error=self.error)


class FakeClient:
    def table(self, name):
        if name == "viewings":
            return FakeQuery([{
                "id": "viewing-1",
                "tenant_id": "tenant-1",
                "tenant_email": "tenant@example.com",
                "tenant_name": None,
                "property": {"title": "Test flat"},
            }])
        if name == "profiles":
            return FakeQuery([{
                "id": "tenant-1",
                "full_name": "Tenant Name",
                "phone": "08012345678",
                "city": "Lagos",
                "state": "Lagos",
            }])
        raise AssertionError("Unexpected table: " + name)


class ViewingServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_owner_viewings_include_verified_tenant_profile_details(self):
        service = ViewingService()
        service.client = FakeClient()

        viewings = await service.list_viewings("owner-1", "owner")

        self.assertEqual(len(viewings), 1)
        self.assertEqual(viewings[0]["tenant_name"], "Tenant Name")
        self.assertEqual(viewings[0]["tenant_email"], "tenant@example.com")
        self.assertEqual(viewings[0]["tenant_phone"], "08012345678")
        self.assertEqual(viewings[0]["tenant_city"], "Lagos")
        self.assertEqual(viewings[0]["tenant_state"], "Lagos")

    async def test_create_viewing_snapshots_authenticated_email_and_profile_details(self):
        service = ViewingService()
        service.client = FakeClient()

        viewing = await service.create_viewing(
            {"property_id": "property-1", "tenant_email": "tenant@example.com"},
            "tenant-1",
            "owner-1",
        )

        self.assertEqual(viewing["tenant_email"], "tenant@example.com")
        self.assertEqual(viewing["tenant_name"], "Tenant Name")
        self.assertEqual(viewing["tenant_phone"], "08012345678")
        self.assertEqual(viewing["tenant_city"], "Lagos")
        self.assertEqual(viewing["tenant_state"], "Lagos")


if __name__ == "__main__":
    unittest.main()

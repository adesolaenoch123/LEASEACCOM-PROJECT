import unittest
from types import SimpleNamespace
from unittest.mock import patch

from services.auth_service import AuthService


def make_profile_client(profile, error=None):
    class ProfileQuery:
        def select(self, _columns):
            return self

        def eq(self, _field, _value):
            return self

        def maybe_single(self):
            return self

        def execute(self):
            if error:
                raise error
            return SimpleNamespace(data=profile)

    return SimpleNamespace(table=lambda _name: ProfileQuery())


class AuthServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_authentication_is_closed_when_supabase_is_unconfigured(self):
        with patch("services.auth_service.settings", SimpleNamespace(
            SUPABASE_URL="",
            SUPABASE_ANON_KEY="",
            SUPABASE_SERVICE_ROLE_KEY="",
            ALLOW_DEMO_AUTH=False,
        )):
            service = AuthService()
            self.assertIsNone(await service.get_session_user("Bearer demo-owner-token"))

    async def test_demo_auth_requires_exact_token_and_explicit_opt_in(self):
        with patch("services.auth_service.settings", SimpleNamespace(
            SUPABASE_URL="",
            SUPABASE_ANON_KEY="",
            SUPABASE_SERVICE_ROLE_KEY="",
            ALLOW_DEMO_AUTH=True,
        )):
            service = AuthService()
            self.assertEqual(
                await service.get_session_user("Bearer demo-owner-token"),
                {"id": "demo-owner", "email": "owner@leaseaccom.local", "role": "owner"},
            )
            self.assertIsNone(await service.get_session_user("Bearer made-up-admin-token"))

    async def test_invalid_supabase_token_never_falls_back_to_demo_user(self):
        client = SimpleNamespace(auth=SimpleNamespace(get_user=unittest.mock.Mock(side_effect=ValueError("invalid token"))))
        settings = SimpleNamespace(
            SUPABASE_URL="https://example.supabase.co",
            SUPABASE_ANON_KEY="public-key",
            SUPABASE_SERVICE_ROLE_KEY="service-key",
            ALLOW_DEMO_AUTH=True,
        )
        with patch("services.auth_service.settings", settings), patch(
            "services.auth_service.create_client", return_value=client
        ):
            service = AuthService()
            self.assertIsNone(await service.get_session_user("Bearer demo-admin-token"))

    async def test_admin_role_must_come_from_app_metadata(self):
        user = SimpleNamespace(
            id="user-1",
            email="user@example.com",
            app_metadata={},
            user_metadata={"account_type": "admin"},
        )
        client = SimpleNamespace(auth=SimpleNamespace(get_user=lambda token: SimpleNamespace(user=user)))
        settings = SimpleNamespace(
            SUPABASE_URL="https://example.supabase.co",
            SUPABASE_ANON_KEY="public-key",
            SUPABASE_SERVICE_ROLE_KEY="service-key",
            ALLOW_DEMO_AUTH=False,
        )
        with patch("services.auth_service.settings", settings), patch(
            "services.auth_service.create_client", return_value=client
        ):
            service = AuthService()
            service.profile_client = SimpleNamespace(
                table=lambda name: SimpleNamespace(
                    select=lambda columns: SimpleNamespace(
                        eq=lambda field, value: SimpleNamespace(
                            maybe_single=lambda: SimpleNamespace(
                                execute=lambda: SimpleNamespace(data={
                                    "account_type": "tenant",
                                    "account_status": "active",
                                })
                            )
                        )
                    )
                )
            )
            result = await service.get_session_user("Bearer valid-token")

        self.assertEqual(result["role"], "tenant")

    async def test_inactive_profiles_are_denied_even_for_metadata_admins(self):
        settings = SimpleNamespace(
            SUPABASE_URL="https://example.supabase.co",
            SUPABASE_ANON_KEY="public-key",
            SUPABASE_SERVICE_ROLE_KEY="service-key",
            ALLOW_DEMO_AUTH=False,
        )

        for app_metadata in ({}, {"role": "admin"}):
            user = SimpleNamespace(
                id="user-1",
                email="user@example.com",
                app_metadata=app_metadata,
                user_metadata={},
            )
            client = SimpleNamespace(
                auth=SimpleNamespace(get_user=lambda token: SimpleNamespace(user=user))
            )
            with self.subTest(app_metadata=app_metadata), patch(
                "services.auth_service.settings", settings
            ), patch("services.auth_service.create_client", return_value=client):
                service = AuthService()
                service.profile_client = make_profile_client({
                    "account_type": "owner",
                    "account_status": "suspended",
                })
                self.assertIsNone(await service.get_session_user("Bearer valid-token"))

    async def test_missing_or_unavailable_profile_fails_closed(self):
        user = SimpleNamespace(
            id="user-1",
            email="user@example.com",
            app_metadata={"role": "admin"},
            user_metadata={},
        )
        client = SimpleNamespace(
            auth=SimpleNamespace(get_user=lambda token: SimpleNamespace(user=user))
        )
        settings = SimpleNamespace(
            SUPABASE_URL="https://example.supabase.co",
            SUPABASE_ANON_KEY="public-key",
            SUPABASE_SERVICE_ROLE_KEY="service-key",
            ALLOW_DEMO_AUTH=False,
        )

        with patch("services.auth_service.settings", settings), patch(
            "services.auth_service.create_client", return_value=client
        ):
            service = AuthService()
            service.profile_client = make_profile_client(None)
            self.assertIsNone(await service.get_session_user("Bearer valid-token"))

            service.profile_client = make_profile_client({"account_type": "owner"})
            self.assertIsNone(await service.get_session_user("Bearer valid-token"))

            service.profile_client = None
            self.assertIsNone(await service.get_session_user("Bearer valid-token"))

            service.profile_client = make_profile_client(
                None,
                RuntimeError("profile lookup failed"),
            )
            with self.assertLogs("services.auth_service", level="ERROR"):
                self.assertIsNone(await service.get_session_user("Bearer valid-token"))

    async def test_admin_app_metadata_is_trusted(self):
        user = SimpleNamespace(
            id="admin-1",
            email="admin@example.com",
            app_metadata={"role": "admin"},
            user_metadata={"account_type": "tenant"},
        )
        client = SimpleNamespace(auth=SimpleNamespace(get_user=lambda token: SimpleNamespace(user=user)))
        settings = SimpleNamespace(
            SUPABASE_URL="https://example.supabase.co",
            SUPABASE_ANON_KEY="public-key",
            SUPABASE_SERVICE_ROLE_KEY="service-key",
            ALLOW_DEMO_AUTH=False,
        )
        with patch("services.auth_service.settings", settings), patch(
            "services.auth_service.create_client", return_value=client
        ):
            service = AuthService()
            service.profile_client = make_profile_client({
                "account_type": "admin",
                "account_status": "active",
            })
            result = await service.get_session_user("Bearer valid-token")

        self.assertEqual(result["role"], "admin")


if __name__ == "__main__":
    unittest.main()
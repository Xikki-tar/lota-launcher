import os
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from auth.auth_storage import load_settings, save_settings


class SettingsTests(TestCase):
    def test_debug_mode_round_trip(self):
        with TemporaryDirectory() as home, patch.dict(os.environ, {"LOTA_LAUNCHER_HOME": home}):
            for enabled in (True, False):
                with self.subTest(enabled=enabled):
                    save_settings({"debug_mode": enabled})
                    self.assertIs(load_settings()["debug_mode"], enabled)

    def test_debug_mode_defaults_to_off(self):
        with TemporaryDirectory() as home, patch.dict(os.environ, {"LOTA_LAUNCHER_HOME": home}):
            self.assertIs(load_settings().get("debug_mode"), False)
            save_settings({"language": "Русский"})
            self.assertIs(load_settings().get("debug_mode"), False)
            save_settings({"debug_mode": "unknown"})
            self.assertIs(load_settings()["debug_mode"], False)

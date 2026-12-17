from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from subprocess import DEVNULL
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from ocr import launcher


class LauncherTest(unittest.TestCase):
    def test_webgpu_opens_chromium_with_one_dedicated_profile(self):
        directory = self.enterContext(TemporaryDirectory())
        with (
            patch.dict("os.environ", {"XDG_DATA_HOME": directory}),
            patch.object(launcher, "local_instance", return_value=True),
            patch("ocr.launcher.subprocess.Popen") as launch,
        ):
            for port in (8765, 9876):
                launcher.open_when_ready(port, "/usr/bin/chromium")
        profile = Path(directory) / "folio/chromium-webgpu"
        self.assertTrue(profile.is_dir())
        self.assertEqual(launch.call_count, 2)
        for call, port in zip(launch.call_args_list, (8765, 9876), strict=True):
            self.assertEqual(call.args[0], [
                "/usr/bin/chromium",
                "--enable-features=Vulkan",
                "--no-first-run",
                "--no-default-browser-check",
                f"--user-data-dir={profile}",
                f"http://127.0.0.1:{port}/#webgpu",
            ])
            self.assertEqual(call.kwargs, {"stdout": DEVNULL, "stderr": DEVNULL, "start_new_session": True})

    def test_default_uses_system_browser(self):
        with (
            patch.object(launcher, "local_instance", return_value=True),
            patch("ocr.launcher.subprocess.run") as launch,
        ):
            launcher.open_when_ready(8765)
        launch.assert_called_once_with(["xdg-open", "http://127.0.0.1:8765/"], check=False)

    def test_webgpu_option_reuses_existing_server(self):
        with (
            patch("sys.argv", ["launch-folio", "--webgpu", "--port", "9876"]),
            patch.object(launcher, "which", return_value="/usr/bin/chromium"),
            patch.object(launcher, "local_instance", return_value=True),
            patch.object(launcher, "open_when_ready") as launch,
        ):
            launcher.main()
        launch.assert_called_once_with(9876, "/usr/bin/chromium")

    def test_no_open_keeps_browser_closed(self):
        with (
            patch("sys.argv", ["launch-folio", "--no-open"]),
            patch.object(launcher, "local_instance", return_value=True),
            patch.object(launcher, "open_when_ready") as launch,
        ):
            launcher.main()
        launch.assert_not_called()

    def test_webgpu_reports_unsupported_option_combinations_and_missing_chromium(self):
        for arguments, status, error in (
            (["--no-open"], 2, "no se puede combinar"),
            (["--install-shortcuts"], 2, "no se puede combinar"),
            ([], 1, "No se encontró Chromium"),
        ):
            with (
                self.subTest(arguments=arguments),
                patch("sys.argv", ["launch-folio", "--webgpu", *arguments]),
                patch.object(launcher, "which", return_value=None),
                redirect_stderr(StringIO()) as stderr,
                self.assertRaises(SystemExit) as exited,
            ):
                launcher.main()
            self.assertEqual(exited.exception.code, status)
            self.assertIn(error, stderr.getvalue())

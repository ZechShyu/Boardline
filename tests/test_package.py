from pathlib import Path
import tempfile
import unittest

class ThemeTests(unittest.TestCase):
    def test_theme_survives_restart_and_rejects_cross_origin_write(self):
        import json
        import threading
        from urllib.error import HTTPError
        from urllib.request import Request, urlopen
        from unittest.mock import patch
        from server import make_server
        with tempfile.TemporaryDirectory() as d, patch("server.theme_path", return_value=Path(d)/"theme.txt"):
            for saved in (False, True):
                with make_server(0) as server:
                    worker = threading.Thread(target=server.serve_forever, daemon=True)
                    worker.start()
                    root = f"http://127.0.0.1:{server.server_port}"
                    try:
                        with urlopen(root, timeout=3) as res:
                            self.assertEqual(b'data-theme="dark"' in res.read(), saved)
                        if not saved:
                            req = lambda origin: Request(root+"/api/theme", data=b'{"theme":"dark"}',
                                                        headers={"Content-Type":"application/json", "Origin":origin})
                            with self.assertRaises(HTTPError) as error:
                                urlopen(req("https://example.invalid"), timeout=3)
                            self.assertEqual(error.exception.code, 403)
                            with urlopen(req(root), timeout=3) as res:
                                self.assertEqual(json.load(res), {"theme":"dark"})
                    finally:
                        server.shutdown()
                        worker.join(3)

class ServerLaunchTests(unittest.TestCase):
    def test_default_launch_uses_new_port_if_previous_version_occupies_it(self):
        from server import make_server
        with make_server(0) as old, make_server(preferred_port=old.server_port) as new:
            self.assertNotEqual(old.server_port,new.server_port)

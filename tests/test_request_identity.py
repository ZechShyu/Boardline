import io
import unittest
from unittest.mock import patch

import server
import sources


class RequestIdentityTests(unittest.TestCase):
    def test_tencent_requests_identify_boardline_without_referrer(self):
        actions = (
            (server.suggest, ('boardline-fixture',)),
            (server.fetch, (sources.URLS['f'], {'param': 'fixture'})),
            (server.fetch, (sources.URLS['k'], {'param': 'fixture'})),
            (server.quote_payload, ('sh600839', 'sh000002')),
        )
        for action, args in actions:
            with self.subTest(action=action.__name__, args=args):
                with patch('sources.urlopen', return_value=io.BytesIO(b'')) as transport:
                    action(*args)
                req = transport.call_args.args[0]
                headers = {k.lower(): v for k, v in req.header_items()}
                self.assertEqual(headers.get('user-agent'), 'BoardLine/1.0.2')
                self.assertNotIn('referer', headers)
                self.assertNotIn('origin', headers)


class OfflineTests(unittest.TestCase):
    def test_missing_source_module_disables_every_request(self):
        with patch.object(server, 'sources', None):
            self.assertFalse(server.online())
            with self.assertRaises(server.DataError):
                server.source_url('f')
            with self.assertRaises(server.DataError):
                server.fetch('https://example.invalid', {})
            with self.assertRaises(server.DataError):
                server.quote_payload('sh600839')

    def test_forced_offline_keeps_module_but_blocks_network(self):
        with patch.object(server, 'forced_offline', True):
            self.assertFalse(server.online())
            with self.assertRaises(server.DataError):
                server.fetch(sources.URLS['k'], {'param': 'fixture'})
            with self.assertRaises(server.DataError):
                server.source_url('q')

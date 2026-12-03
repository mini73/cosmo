import unittest
from app.links import normalized, public_address, snapshot


class LinkTests(unittest.TestCase):
    def test_public_only(self):
        for ip in ("127.0.0.1","192.168.1.1","169.254.1.1","::1","::ffff:127.0.0.1"):
            self.assertFalse(public_address(ip))
        self.assertTrue(public_address("1.1.1.1"))
        self.assertEqual(normalized("HTTPS://EXAMPLE.COM/p?q=a&q=b#section"),"https://example.com/p?q=a&q=b")
        for url in ("file:///tmp/private","https://name:secret@example.com","ftp://example.com"):
            with self.assertRaises(ValueError): normalized(url)

    def test_local_snapshot_ignores_active_content(self):
        title, paragraphs = snapshot("<title>자료</title><p>첫 문단</p><script>private()</script><p>둘</p>")
        self.assertEqual((title,paragraphs),("자료",["첫 문단","둘"]))

    def test_pinned_redirect_rechecks_dns_and_retains_query(self):
        import io
        import socket
        from unittest.mock import MagicMock, patch
        from app.links import fetch_html
        for second_ip, permitted in (("8.8.8.8",True),("127.0.0.1",False)):
            redirects=b"HTTP/1.1 302 Found\r\nLocation: http://next.example/test?a=1\r\nContent-Length: 0\r\n\r\n"
            html=b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: 8\r\n\r\n<p>X</p>"
            sockets=[MagicMock(),MagicMock()]
            for sock,data in zip(sockets,[redirects,html]): sock.makefile.return_value=io.BytesIO(data)
            addresses=[[(socket.AF_INET,socket.SOCK_STREAM,6,"",(ip,80))] for ip in ("1.1.1.1",second_ip)]
            with patch("app.links.socket.getaddrinfo",side_effect=addresses),patch("app.links.socket.socket",side_effect=sockets):
                if permitted:
                    self.assertEqual(fetch_html("http://first.example/")[0],b"<p>X</p>")
                    sockets[1].connect.assert_called_once_with(("8.8.8.8",80))
                    self.assertIn(b"GET /test?a=1",sockets[1].sendall.call_args.args[0])
                else:
                    with self.assertRaises(ValueError): fetch_html("http://first.example/")
                    sockets[1].connect.assert_not_called()

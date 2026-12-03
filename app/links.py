import http.client
import ipaddress
import re
import socket
import ssl
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit

MAX_HTML = 2_000_000


def normalized(url):
    if not isinstance(url,str) or len(url) > 8192 or re.search(r"[\x00-\x20\x7f\\\\]",url):
        raise ValueError("유효한 공개 URL을 입력해 주세요.")
    parts = urlsplit(url)
    if parts.scheme not in ("http","https") or not parts.hostname or parts.username is not None:
        raise ValueError("공개 HTTP 또는 HTTPS URL이 필요합니다.")
    host = parts.hostname.encode("idna").decode("ascii")
    if ":" in host:
        host = "[" + host + "]"
    if parts.port is not None:
        host += ":" + str(parts.port)
    return urlunsplit((parts.scheme,host,parts.path or "/",parts.query,""))


def public_address(address):
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped or ip.sixtofour or ip.teredo or not ip in ipaddress.ip_network("2000::/3"):
            return False
    return ip.is_global and not ip.is_multicast


def caption_extension(url):
    path=urlsplit(url).path.lower()
    return next((ext for ext in ("vtt","srt") if path.endswith("."+ext)),"")


def caption_cues(content, loss):
    stamp = r"(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})"
    def ms(values):
        h, m, s, f = (int(x or 0) for x in values)
        if m >= 60 or s >= 60:
            raise ValueError("자막 시간 범위 초과")
        return ((h*60+m)*60+s)*1000+f
    for part in re.split(r"\n[ \t]*\n", content.replace("\r\n","\n").replace("\r","\n")):
        lines = part.strip().splitlines()
        for i, line in enumerate(lines):
            if "-->" not in line:
                continue
            match = re.fullmatch(stamp + r"\s+-->\s+" + stamp + r"(?:\s+.*)?", line)
            if not match:
                loss("자막 시간 형식 미확인")
                break
            start, end = ms(match.groups()[:4]), ms(match.groups()[4:])
            if end <= start:
                loss("역순 자막 시간")
                break
            yield line, "\n".join(lines[i+1:]), {"start_ms": start, "end_ms": end}
            break

def caption_snapshot(content):
    missing=[]
    lines=[line+"\n"+text for line,text,_ in caption_cues(content,missing.append) if text.strip()]
    if not lines or missing:
        raise ValueError("완전한 시간 위치를 확인할 수 없습니다.")
    return lines


def fetch_html(url):
    accepted=("text/vtt","text/plain","application/x-subrip") if caption_extension(url) else ("text/html",)
    for _ in range(5):
        url = normalized(url)
        parts = urlsplit(url)
        port = parts.port or (443 if parts.scheme == "https" else 80)
        if port not in (80,443):
            raise ValueError("지원하지 않는 포트입니다.")
        records = socket.getaddrinfo(parts.hostname,port,type=socket.SOCK_STREAM)
        if not records or not all(public_address(r[4][0]) for r in records):
            raise ValueError("공개 주소만 수집할 수 있습니다.")
        family,kind,proto,_,address = records[0]
        sock = socket.socket(family,kind,proto)
        conn = http.client.HTTPConnection(parts.hostname,port,timeout=5)
        try:
            sock.settimeout(5)
            sock.connect(address)
            if parts.scheme=="https":
                sock = ssl.create_default_context().wrap_socket(sock,server_hostname=parts.hostname)
            conn.sock = sock
            conn.request("GET",urlunsplit(("","",parts.path,parts.query,"")),headers={"Accept":", ".join(accepted)})
            response = conn.getresponse()
            if response.status in (301,302,303,307,308):
                location = response.getheader("Location")
                if not location: raise ValueError("이동할 URL이 없습니다.")
                url = urljoin(url,location)
                continue
            if response.status != 200 or response.headers.get_content_type() not in accepted:
                raise ValueError("공개 HTML 본문을 확보하지 못했습니다.")
            raw = response.read(MAX_HTML+1)
            if len(raw)>MAX_HTML: raise ValueError("HTML 크기 제한을 초과했습니다.")
            return raw,response.headers.get_content_charset() or "utf-8"
        finally:
            conn.close()
            sock.close()
    raise ValueError("리다이렉트 한도를 초과했습니다.")


class Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = ""
        self.paragraphs = []
        self.parts = []
        self.tag = ""
        self.skip = 0

    def flush(self):
        value = " ".join("".join(self.parts).split())
        if value:
            if self.tag == "title": self.title = value
            else: self.paragraphs.append(value)
        self.parts.clear()

    def handle_starttag(self,tag,attrs):
        if tag in ("script","style","template"): self.skip += 1
        elif not self.skip and tag in ("title","p","div","br","li","h1","h2","h3"):
            self.flush()
            self.tag = tag

    def handle_endtag(self,tag):
        if tag in ("script","style","template"): self.skip = max(0,self.skip-1)
        elif not self.skip and tag in ("title","p","div","li","h1","h2","h3"):
            self.flush()
            self.tag = ""

    def handle_data(self,data):
        if not self.skip: self.parts.append(data)


def snapshot(html):
    parser = Paragraphs()
    parser.feed(html)
    parser.close()
    parser.flush()
    return parser.title, parser.paragraphs

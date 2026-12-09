"""Local HTTP server for A-share close-to-close scenario analysis."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import argparse
import errno
import hashlib
import json
import os
import re
import tempfile
import sys
import socket
import threading
import webbrowser

try:  # 行情接口是可摘除的模块，删除 sources.py 即进入离线模式。
    import sources
except ImportError:
    sources = None

VERSION = "1.0.2"
OFFLINE_NOTE = "当前离线模式：行情接口模块未加载。可在页面「离线导入」粘贴收盘数据，或恢复 sources.py 后重启。"
KLINE_SOURCE = getattr(sources, "KLINE_LABEL", "") if sources else ""
QUOTE_SOURCE = getattr(sources, "QUOTE_LABEL", "") if sources else ""
forced_offline = False

STATIC = Path(__file__).resolve().parent / "static"
SCRIPT_TAGS = b'<script src="/calc.js" defer></script>\n<script src="/app.js" defer></script>'
BUNDLE = b"\n;\n".join((STATIC / name).read_bytes() for name in ("calc.js", "app.js"))
BUNDLE_PATH = "/assets/board." + hashlib.sha256(BUNDLE).hexdigest()[:16] + ".js"
RAW_PAGE = (STATIC / "index.html").read_bytes().replace(b"\r\n", b"\n")
if RAW_PAGE.count(SCRIPT_TAGS) != 1:
    raise RuntimeError("Missing the expected frontend entry scripts")
PAGE = RAW_PAGE.replace(SCRIPT_TAGS, f'<script src="{BUNDLE_PATH}" defer></script>'.encode("ascii"))

CHINA = timezone(timedelta(hours=8))
INDEX = {
    "sh": ("sh000002", "上证A股指数", "sh000001", "上证综指"),
    "sz": ("sz399107", "深证A股指数", "sz399106", "深证综指"),
}
CODE = re.compile(r"(?:sh(?:600|601|603|605)|sz(?:000|001|002|003))\d{3}\Z")

class DataError(Exception):
    pass

def online():
    return sources is not None and not forced_offline

def source_url(key):
    if not online():
        raise DataError(OFFLINE_NOTE)
    return sources.URLS[key]

def fetch(url, params):
    if not online():
        raise DataError(OFFLINE_NOTE)
    return sources.fetch(url, params)

def symbol(q):
    q = q.strip().lower()
    if re.fullmatch(r"\d{6}\.(sh|sz)", q):
        q = q[-2:] + q[:6]
    if re.fullmatch(r"\d{6}", q):
        q = ("sh" if q.startswith("6") else "sz") + q
    if not CODE.fullmatch(q):
        raise DataError("请选择沪深主板 A 股；暂不覆盖创业板、科创板、北交所或基金。")
    return q

def suggest(q):
    if not 1 <= len(q) <= 26 or not re.fullmatch(r"[\w.* -]+", q):
        raise DataError("请输入股票名称、拼音或 6 位代码。")
    if re.fullmatch(r"(?:sh|sz)?\d{6}(?:\.(?:sh|sz))?", q, re.I):
        return [{"code": symbol(q), "name": q}]
    raw = fetch(source_url("s"), {"q": q, "t": "all"})
    out = []
    for entry in raw.partition('"')[2].rpartition('"')[0].split("^"):
        parts = entry.split("~")
        if len(parts) < 3:
            continue
        s = parts[0] + parts[1]
        if CODE.fullmatch(s):
            name=re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m.group(1),16)), parts[2])
            if all(row["code"] != s for row in out):
                out.append({"code":s, "name":name})
    return out[:10]

def get_series(s, adjusted):
    api = source_url("f" if adjusted else "k")
    param = f"{s},day,,,50" + (",qfq" if adjusted else "")
    payload = json.loads(fetch(api, {"param":param}))
    blob = payload.get("data", {}).get(s, {})
    quote = blob.get("qt", {}).get(s, [])
    rows = blob.get("qfqday") if adjusted else None
    rows = rows or blob.get("day")
    if not isinstance(rows,list) or len(rows)<11:
        raise DataError(f"{s[2:]} 日线数据不足或行情源暂不可用。")
    result = {}
    for row in rows:
        if not isinstance(row,list) or len(row)<5 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",row[0]):
            raise DataError("行情源返回了无法识别的日期。")
        try:
            value=Decimal(row[2])
            if not value.is_finite() or not value>0:
                raise InvalidOperation
        except (TypeError, InvalidOperation, ValueError):
            raise DataError("行情源返回了无效的价格或点位。") from None
        if row[0] in result:
            raise DataError("行情源返回了重复的交易日。")
        result[row[0]]=format(value, "f")
    return result, quote[1] if isinstance(quote,list) and len(quote)>1 else s[2:]

def align(raw, adjusted, official, proxy, now, window=10, strict=True):
    date = now.date().isoformat()
    last_ok = lambda day: day < date or (day == date and now.hour >= 16)
    calendar = [d for d in sorted(official) if last_ok(d)]
    days = calendar[-(window+1):]
    if len(days)<window+1:
        raise DataError(f"已收盘的指数历史不足 {window+1} 条。")
    if strict and len([d for d in raw if last_ok(d)])<window+6:
        raise DataError("股票历史不足或可能处于新股无涨跌幅限制阶段。")
    if any(d not in raw or d not in adjusted for d in days):
        raise DataError("所选窗口内个股和指数日期无法完整对齐，可能停牌或数据尚未更新。")
    if any(Decimal(raw[d]) != Decimal(adjusted[d]) for d in days):
        raise DataError("所选窗口内不复权与前复权价格不一致，可能涉及除权除息；不按普通前收盘推演。")
    if strict and (now.date()-datetime.fromisoformat(days[-1]).date()).days > 7:
        raise DataError("行情源最后交易日距今超过 7 天，请检查数据源。")
    return [{"date":d,"p":raw[d],"i":official[d],"proxy":proxy.get(d)} for d in days]

def history(code, now=None, window=10):
    s = symbol(code)
    i,iname,proxy,pname = INDEX[s[:2]]
    with ThreadPoolExecutor(max_workers=4) as pool:
        fraw=pool.submit(get_series,s,False)
        fad=pool.submit(get_series,s,True)
        fi=pool.submit(get_series,i,True)
        fp=pool.submit(get_series,proxy,True)
        raw,name=fraw.result()
        adjusted,_=fad.result()
        official,_=fi.result()
        try:
            alt,_=fp.result()
        except Exception:
            alt={}
    if not isinstance(name,str) or name in {"",s[2:]}:
        raise DataError("行情源未返回证券名称，无法确认标的。")
    if name.upper().startswith(("N", "C", "退")) or "退市" in name:
        raise DataError("暂不支持新股或退市整理等特殊阶段。")
    if window == 30 and "ST" in name.upper():
        raise DataError("30 日推演暂不覆盖风险警示股票。")
    return {"code":s,"name":name,"index":{"code":i[2:],"name":iname},"proxy":{"code":proxy[2:],"name":pname},
            "rows":align(raw,adjusted,official,alt,now or datetime.now(CHINA),window), "source":KLINE_SOURCE or "第三方行情"}

def import_dataset(payload):
    """把用户粘贴的收盘数据整理成与 history() 相同的结构。"""
    if type(payload) is not dict:
        raise DataError("导入内容格式无效。")
    s = symbol(str(payload.get("code", "")))
    name = str(payload.get("name") or "").strip()[:40] or s[2:]
    text = payload.get("csv")
    if not isinstance(text, str) or not text.strip():
        raise DataError("请粘贴至少 11 行「日期,收盘价,指数」。")
    if len(text) > 200_000:
        raise DataError("导入内容过长。")
    raw, official, proxy = {}, {}, {}
    for line_number, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line or line[0] in "#;":
            continue
        parts = [part.strip() for part in re.split(r"[,\t]+", line)]
        if len(parts) < 3:
            raise DataError(f"第 {line_number} 行格式应为「日期,收盘价,指数」。")
        day = parts[0]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
            raise DataError(f"第 {line_number} 行日期需为 YYYY-MM-DD。")
        values = []
        for value in parts[1:4]:
            try:
                number = Decimal(value)
                if not number.is_finite() or number <= 0:
                    raise InvalidOperation
            except (InvalidOperation, ValueError):
                raise DataError(f"第 {line_number} 行的价格或点位无效。") from None
            values.append(format(number, "f"))
        if day in raw:
            raise DataError(f"第 {line_number} 行日期 {day} 重复。")
        raw[day] = values[0]
        official[day] = values[1]
        if len(values) > 2:
            proxy[day] = values[2]
    if len(raw) < 11:
        raise DataError("至少需要 11 个交易日的收盘数据。")
    window = 30 if len(raw) >= 31 else 10
    now = datetime.fromisoformat(max(raw)).replace(hour=17, tzinfo=CHINA)
    i, iname, p, pname = INDEX[s[:2]]
    return {"code": s, "name": name, "index": {"code": i[2:], "name": iname},
            "proxy": {"code": p[2:], "name": pname},
            "rows": align(raw, raw, official, proxy, now, window, strict=False),
            "window": window, "source": "本地导入"}

def parse_quote(raw, symbol_code, check_limits=False):
    entries = re.findall(r'\bv_' + re.escape(symbol_code) + r'\s*=\s*"([^"\r\n]+)"', raw)
    f = entries[0].split("~") if len(entries) == 1 else []
    if len(f) < 49 or f[2] != symbol_code[2:] or not re.fullmatch(r"\d{14}", f[30]):
        raise DataError("个股或基准报价不可用，暂不试算。")
    def positive(k):
        value = f[k]
        if not re.fullmatch(r"\d{1,9}(?:\.\d{1,6})?", value) or Decimal(value) <= 0:
            raise DataError("报价缺少有效价格或涨跌停价，暂不试算。")
        return value
    try:
        stamp = datetime.strptime(f[30], "%Y%m%d%H%M%S").replace(tzinfo=CHINA)
    except ValueError:
        raise DataError("行情时间无法识别，暂不试算。") from None
    out = {"price": positive(3), "prev": positive(4), "stamp": stamp.isoformat()}
    if check_limits:
        out.update(high=positive(47), low=positive(48))
        if not Decimal(out["low"]) <= Decimal(out["price"]) <= Decimal(out["high"]):
            raise DataError("现价和当日涨跌停价不一致，暂不试算。")
    return out
def parse_quotes(raw, stock, benchmark):
    return parse_quote(raw, stock, check_limits=True), parse_quote(raw, benchmark)


def quote_payload(*symbols):
    if not online():
        raise DataError(OFFLINE_NOTE)
    return sources.quote_payload(*symbols)


def fetch_quotes(stock, benchmark):
    return parse_quotes(quote_payload(stock, benchmark), stock, benchmark)


def session_at(now):
    if now.weekday() > 4:
        return None
    minute = now.hour * 60 + now.minute
    if 570 <= minute < 690:
        return "am"
    if 780 <= minute < 900:
        return "pm"
    return None


def intraday_period(now):
    if now.weekday() < 5 and 690 <= now.hour * 60 + now.minute < 780:
        return "lunch"
    return session_at(now)


def stock_quote(code, now=None):
    stock = symbol(code)
    start = (now or datetime.now(CHINA)).astimezone(CHINA)
    if start.weekday() > 4 or (start.hour, start.minute) < (9, 30):
        return {"state":"unavailable"}
    quote = parse_quote(quote_payload(stock), stock)
    stamp = datetime.fromisoformat(quote["stamp"])
    current = (now or datetime.now(CHINA)).astimezone(CHINA)
    age = (current - stamp).total_seconds()
    if stamp.date() != current.date() or age < -5:
        return {"state":"unavailable"}
    session = session_at(current)
    hm = stamp.hour * 60 + stamp.minute
    now_minute = current.hour * 60 + current.minute
    if session and -5 <= age <= 120 and session_at(stamp)==session:
        state = "live"
    elif 690 <= now_minute < 780 and 688 <= hm <= 691:
        state = "lunch"
    elif now_minute >= 900 and hm >= 900:
        state = "settled"
    else:
        return {"state":"unavailable"}
    return {"state":state,"code":stock,"price":quote["price"],"prev":quote["prev"],"asOf":quote["stamp"]}


def intraday(code, now=None):
    stock = symbol(code)
    benchmark = INDEX[stock[:2]][0]
    start = (now or datetime.now(CHINA)).astimezone(CHINA)
    if intraday_period(start) is None:
        return {"state":"closed", "reason":"当前不在盘中试算时段。收盘后和周末不使用旧报价。"}
    qstock, qindex = fetch_quotes(stock, benchmark)
    current = (now or datetime.now(CHINA)).astimezone(CHINA)
    state = intraday_period(current)
    stamps = [datetime.fromisoformat(q["stamp"]) for q in (qstock, qindex)]
    def current_quote(stamp):
        age = (current - stamp).total_seconds()
        if stamp.date() != current.date() or age < -5:
            return False
        if state == "lunch":
            return 689 <= stamp.hour * 60 + stamp.minute <= 691
        return session_at(stamp) == state and age <= 120
    if state is None:
        return {"state":"closed", "reason":"当前交易时段已结束。"}
    if not all(map(current_quote, stamps)) or abs((stamps[0]-stamps[1]).total_seconds()) > 60:
        if state == "lunch":
            return {"state":"stale", "reason":"未取得同一交易日时间对齐的午盘报价，暂不试算。"}
        return {"state":"stale", "reason":"个股和基准没有同时取得有效盘中报价，暂不显示试算。节假日、停牌或数据延迟时也会出现。"}
    return {"state":"lunch" if state == "lunch" else "live", "code":stock, "benchmark":benchmark[2:], "stock":qstock,
            "index":qindex, "asOf":min(stamps).isoformat(), "source":QUOTE_SOURCE or "第三方行情"}


def theme_path():
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "BoardLine" / "theme.txt"
    return Path.home() / ".config" / "boardline" / "theme.txt"


def get_theme():
    try:
        with theme_path().open(encoding="ascii") as prefs:
            return "dark" if prefs.read(8).strip() == "dark" else "light"
    except (OSError, UnicodeError):
        return "light"


def save_theme(theme):
    path = theme_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", dir=path.parent, delete=False) as file:
            temporary = Path(file.name)
            file.write(theme)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        if sys.stderr is not None:  # Windowed executables have no standard error stream.
            super().log_message(format, *args)

    def reply(self, body, content_type, status=200):
        self.send_response(status)
        self.send_header("Content-Type",content_type)
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def as_json(self,data,status=200):
        self.reply(json.dumps(data,ensure_ascii=False).encode(),"application/json; charset=utf-8",status)

    def do_POST(self):
        allowed = {f"{host}:{self.server.server_port}" for host in ("127.0.0.1", "localhost")}
        host = self.headers.get("Host")
        if host not in allowed or self.headers.get("Origin") != f"http://{host}":
            self.as_json({"error": "仅支持同源本机访问。"}, 403); return
        if self.path == "/api/import":
            self.do_import(); return
        if self.path != "/api/theme":
            self.as_json({"error": "页面不存在。"}, 404); return
        if self.headers.get_content_type() != "application/json":
            self.as_json({"error": "不支持的设置格式。"}, 415); return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 1 <= size <= 64:
                raise ValueError()
            payload = json.loads(self.rfile.read(size))
            if type(payload) is not dict or payload.get("theme") not in ("light", "dark"):
                raise ValueError()
        except (ValueError, TypeError):
            self.as_json({"error": "无效的外观设置。"}, 400); return
        try:
            save_theme(payload["theme"])
        except OSError:
            self.as_json({"error": "无法保存外观设置。"}, 500); return
        self.as_json({"theme": payload["theme"]})

    def do_import(self):
        if self.headers.get_content_type() != "application/json":
            self.as_json({"error": "不支持的导入格式。"}, 415); return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 1 <= size <= 262_144:
                raise ValueError()
            payload = json.loads(self.rfile.read(size))
        except (ValueError, TypeError):
            self.as_json({"error": "导入内容无法解析。"}, 400); return
        try:
            self.as_json(import_dataset(payload))
        except DataError as error:
            self.as_json({"error": str(error)}, 422)

    def do_GET(self):
        host=self.headers.get("Host","").split(":")[0]
        if host not in {"127.0.0.1", "localhost"}:
            self.as_json({"error":"仅支持本机访问。"},403); return
        u=urlsplit(self.path)
        q=parse_qs(u.query)
        try:
            if u.path=="/api/status":
                self.as_json({"online":online(),"version":VERSION});return
            if u.path=="/api/search":
                self.as_json(suggest(q.get("q",[""])[0]));return
            if u.path=="/api/history":
                self.as_json(history(q.get("code",[""])[0]));return
            if u.path=="/api/history30":
                self.as_json(history(q.get("code",[""])[0],window=30));return
            if u.path=="/api/stock-quote":
                self.as_json(stock_quote(q.get("code",[""])[0]));return
            if u.path=="/api/intraday":
                self.as_json(intraday(q.get("code",[""])[0]));return
            if u.path == "/":
                page = PAGE
                if get_theme() == "dark":
                    page = PAGE.replace(b'<html lang="zh-CN">', b'<html lang="zh-CN" data-theme="dark">', 1)
                self.reply(page, "text/html; charset=utf-8");return
            if u.path == BUNDLE_PATH:
                self.reply(BUNDLE, "text/javascript; charset=utf-8");return
            if u.path == "/style.css":
                self.reply((STATIC / "style.css").read_bytes(),"text/css; charset=utf-8");return
            self.as_json({"error":"页面不存在。"},404)
        except DataError as e:
            self.as_json({"error":str(e)},422)
        except Exception as e:
            self.log_error("%s",type(e).__name__)
            self.as_json({"error":"行情源暂不可用，请重试。"},502)

class LocalServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can permit a second process to bind the same port.
    allow_reuse_address = sys.platform != "win32"
    allow_reuse_port = False

    def server_bind(self):
        if sys.platform == "win32":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(port=None, preferred_port=8765):
    try:
        return LocalServer(("127.0.0.1",preferred_port if port is None else port),Handler)
    except OSError as error:
        if port is not None or (error.errno != errno.EADDRINUSE and getattr(error,"winerror",None)!=10048):
            raise
        return LocalServer(("127.0.0.1",0),Handler)

def main():
    global forced_offline
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port",type=int,help="explicit local port; by default, try 8765 then an available port")
    p.add_argument("--no-browser",action="store_true")
    p.add_argument("--offline",action="store_true",help="disable every outbound request; rely on imported data")
    args=p.parse_args()
    forced_offline=args.offline
    with make_server(args.port) as server:
        url=f"http://127.0.0.1:{server.server_port}/"
        mode="" if online() else "（离线模式：数据请用「离线导入」）"
        print(f"运行中：{url}{mode}（Ctrl+C 退出）",flush=True)
        if not args.no_browser:
            threading.Timer(.35,webbrowser.open,args=(url,)).start()
        try: server.serve_forever()
        except KeyboardInterrupt: pass
if __name__=="__main__":
    main()

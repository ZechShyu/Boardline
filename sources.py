"""第三方行情接口。

这是项目中唯一与外部服务通信的模块。删除本文件即可让板线进入离线模式：
界面、计算和「离线导入」仍然可用，但程序不会再打开任何对外连接。

这里没有、也不应该有任何密钥：接口为免鉴权的公开网页端点。

如你是有权主体并认为本模块的使用方式不妥，请通过 GitHub Issues 反馈：
https://github.com/ZechShyu/Boardline/issues
"""

from urllib.parse import urlencode
from urllib.request import Request, urlopen

USER_AGENT = "BoardLine/1.0.2"
TIMEOUT = 7

URLS = {
    "f": "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
    "k": "https://web.ifzq.gtimg.cn/appstock/app/kline/kline",
    "s": "https://smartbox.gtimg.cn/s3/",
    "q": "https://qt.gtimg.cn/q=",
}

KLINE_LABEL = "腾讯财经 · 日线"
QUOTE_LABEL = "腾讯行情"


def fetch(url, params):
    """GET 一个端点并解码。smartbox 仍以 GB18030 返回名称。"""
    req = Request(url + "?" + urlencode(params),
                  headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with urlopen(req, timeout=TIMEOUT) as response:
        return response.read(750_000).decode("gb18030" if "smartbox." in url else "utf-8")


def quote_payload(*symbols):
    """取实时报价原文。"""
    req = Request(URLS["q"] + ",".join(symbols),
                  headers={"User-Agent": USER_AGENT, "Cache-Control": "no-cache"})
    with urlopen(req, timeout=TIMEOUT) as response:
        return response.read(16_384).decode("gb18030")

"""Windows desktop entry point for BoardLine."""
import ctypes
import threading


def main():
    import webview

    from server import make_server

    # No JavaScript bridge and no listening sockets on external interfaces.
    # The selected ephemeral port belongs only to this app instance.
    webview.settings["ALLOW_FILE_URLS"] = False
    with make_server(0) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            webview.create_window(
                "板线 1.0.2 · A 股异动测算",
                f"http://127.0.0.1:{server.server_port}/",
                width=1150, height=800, min_size=(720, 520),
                text_select=True, zoomable=True, background_color="#eef3f8",
            )
            webview.start(gui="edgechromium")
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        ctypes.windll.user32.MessageBoxW(
            None, f"无法启动板线。请确认系统已安装 Microsoft Edge WebView2 运行时。\n\n{error}",
            "板线启动失败", 0x10,
        )
        raise SystemExit(1)

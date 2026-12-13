"""uml-viewer: локальная служба модуля.

Раздаёт статику модуля и хранит настройки параметров в settings.json
рядом с собой. Стандартная библиотека только — без установки пакетов.

  python server.py [порт]        (Ctrl+C — стоп)

API:
  GET  /api/settings  -> {"переменные": {имя: текст}}
  POST /api/settings  <- то же тело; записывает settings.json
"""
import json
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SETTINGS = ROOT / "settings.json"
TEMPLATES = ROOT / "templates.json"


def default_templates() -> dict:
    if TEMPLATES.exists():
        return json.loads(TEMPLATES.read_text(encoding="utf-8")).get("шаблоны", {})
    return {}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):  # тишина консоли
        pass

    def end_headers(self):
        # статика без кэша: иначе браузер по эвристике берёт старый
        # модуль после правки (304 в ту же секунду)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        b = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/api/settings":
            if SETTINGS.exists():
                data = json.loads(SETTINGS.read_text(encoding="utf-8"))
            else:
                data = {"переменные": {}}
            # шаблоны: встроенная библиотека + переопределения из settings.json
            tpl = default_templates()
            if isinstance(data.get("шаблоны"), dict):
                tpl.update(data["шаблоны"])
            data["шаблоны"] = tpl
            self._send(200, json.dumps(data, ensure_ascii=False))
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/settings":
            n = int(self.headers.get("Content-Length", 0))
            try:
                data = json.loads(self.rfile.read(n).decode("utf-8"))
                if not isinstance(data, dict) or \
                        not isinstance(data.get("переменные"), dict):
                    raise ValueError
                if "шаблоны" in data and not isinstance(data["шаблоны"], dict):
                    raise ValueError
            except Exception:
                self._send(400, '{"error":"ожидается {\\"переменные\\": {...}}"}')
                return
            SETTINGS.write_text(
                json.dumps(data, ensure_ascii=False, indent=2),
                encoding="utf-8")
            self._send(200, "{}")
            return
        self._send(404, "нет такой двери")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 18410
    print(f"uml-viewer: http://127.0.0.1:{port}/  (Ctrl+C — стоп)")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()

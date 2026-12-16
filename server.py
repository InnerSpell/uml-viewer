"""uml-viewer: локальная служба модуля.

Раздаёт статику модуля и хранит настройки параметров в settings.json
рядом с собой. Стандартная библиотека только — без установки пакетов.

  python server.py [порт]        (Ctrl+C — стоп)

API:
  GET  /api/settings  -> {"переменные": {имя: текст}}
  POST /api/settings  <- то же тело; записывает settings.json
  POST /api/generate  <- {"prompt": "...", "system": "...", "model": "..."}
                       -> {"text": "...", "model": "...", "secs": N}
                       | 502 {"error": "..."}  — прокси на LLM-дверь
                       (мост deepseek llm-flow/bridges; адрес — параметр
                       llm_endpoint/llm_model в settings.json, не в коде)
"""
import json
import sys
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SETTINGS = ROOT / "settings.json"
TEMPLATES = ROOT / "templates.json"
DEFAULT_LLM_ENDPOINT = "http://127.0.0.1:18211/chat/completions"
DEFAULT_LLM_MODEL = "deepseek-chat"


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

    def _llm_target(self):
        """Эффективные endpoint/модель: settings.json → дефолт (локальный мост)."""
        endpoint, model = DEFAULT_LLM_ENDPOINT, DEFAULT_LLM_MODEL
        try:
            if SETTINGS.exists():
                data = json.loads(SETTINGS.read_text(encoding="utf-8"))
                ep = data.get("llm_endpoint") or \
                    (data.get("переменные") or {}).get("llm_endpoint")
                md = data.get("llm_model") or \
                    (data.get("переменные") or {}).get("llm_model")
                if ep:
                    endpoint = str(ep)
                if md:
                    model = str(md)
        except Exception:
            pass
        return endpoint, model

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
            ep, md = self._llm_target()
            data["llm_endpoint"] = ep
            data["llm_model"] = md
            self._send(200, json.dumps(data, ensure_ascii=False))
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/generate":
            n = int(self.headers.get("Content-Length", 0))
            try:
                req = json.loads(self.rfile.read(n).decode("utf-8"))
                prompt = str(req.get("prompt", ""))
                if not prompt.strip():
                    raise ValueError
            except Exception:
                self._send(400, '{"error":"ожидается {\\"prompt\\": \\"текст\\"}"}')
                return
            endpoint, model = self._llm_target()
            messages = []
            if str(req.get("system", "")).strip():
                messages.append({"role": "system", "content": req["system"]})
            messages.append({"role": "user", "content": prompt})
            body = json.dumps({
                "model": str(req.get("model") or model),
                "messages": messages,
                "stream": False,
            }).encode("utf-8")
            try:
                r = urllib.request.urlopen(urllib.request.Request(
                    endpoint, data=body, method="POST",
                    headers={"Content-Type": "application/json"}), timeout=150)
                ans = json.load(r)
            except urllib.error.HTTPError as e:
                self._send(502, json.dumps(
                    {"error": "апстрим: " +
                     e.read()[:300].decode("utf-8", "replace")},
                    ensure_ascii=False))
                return
            except Exception as e:
                self._send(502, json.dumps(
                    {"error": "LLM-дверь недоступна: " + str(e) +
                     " — поднимите мост или проверьте llm_endpoint в settings.json"},
                    ensure_ascii=False))
                return
            text = ((ans.get("choices", [{}])[0].get("message", {}) or {})
                    .get("content", ""))
            self._send(200, json.dumps(
                {"text": text, "model": ans.get("model", ""),
                 "secs": ans.get("secs")}, ensure_ascii=False))
            return
        if self.path == "/api/settings":
            n = int(self.headers.get("Content-Length", 0))
            try:
                data = json.loads(self.rfile.read(n).decode("utf-8"))
                if not isinstance(data, dict) or \
                        not isinstance(data.get("переменные"), dict):
                    raise ValueError
                if "шаблоны" in data and not isinstance(data["шаблоны"], dict):
                    raise ValueError
                for k in ("llm_endpoint", "llm_model"):
                    if k in data and not isinstance(data[k], str):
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

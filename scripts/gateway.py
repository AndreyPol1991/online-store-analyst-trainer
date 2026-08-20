"""
ЕДИНАЯ ТОЧКА ВХОДА В СТЕНД (шлюз / reverse proxy).

ЗАЧЕМ ОН НУЖЕН:
Обычный запуск отдаёт пять адресов — витрина :8080 и четыре сервиса :8001-8004.
Это удобно на своём компьютере, но чтобы показать стенд ученикам через интернет,
пришлось бы пробрасывать наружу пять портов и раздавать пять ссылок.

Шлюз собирает всё под ОДНИМ адресом:

    /                       -> витрина магазина (статика из frontend/)
    /svc/user/...           -> user-service      (127.0.0.1:8001)
    /svc/product/...        -> product-service   (127.0.0.1:8002)
    /svc/inventory/...      -> inventory-service (127.0.0.1:8003)
    /svc/order/...          -> order-service     (127.0.0.1:8004)

Наружу торчит один порт — его и отдают туннелю (cloudflared) или в локальную сеть.
Разделение по сервисам никуда не делось: в DevTools по-прежнему видно, что
каталог запрашивается у product-service, а заказ — у order-service. Только
адресуются они префиксом пути, а не номером порта.

ЭТО УЧЕБНЫЙ СТЕНД БЕЗ АВТОРИЗАЦИИ. Открывая его в интернет, вы открываете его всем.

Запуск (сервисы уже должны работать — scripts/run_all.py):
    python scripts/gateway.py
"""

import json
import os
import pathlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import httpx

ROOT = pathlib.Path(__file__).resolve().parents[1]
FRONTEND_DIR = ROOT / "frontend"
PORT = int(os.getenv("GATEWAY_PORT", "8090"))

# Куда перенаправлять запросы: префикс пути -> адрес живого сервиса.
UPSTREAMS = {
    "user": "http://127.0.0.1:8001",
    "product": "http://127.0.0.1:8002",
    "inventory": "http://127.0.0.1:8003",
    "order": "http://127.0.0.1:8004",
}

# Заголовки, которые нельзя копировать «как есть»: их формирует сам сервер.
HOP_BY_HOP = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "content-length",
    "content-encoding", "host",
}

# Витрина должна понять, что работает через шлюз, а не по портам напрямую.
GATEWAY_MARKER = '<script>window.STAND_API_MODE = "gateway";</script>\n</head>'

client = httpx.Client(timeout=30.0, follow_redirects=False)


def split_service(path: str) -> tuple[str, str] | None:
    """'/svc/product/api/products?limit=2' -> ('product', '/api/products?limit=2')"""
    if not path.startswith("/svc/"):
        return None
    rest = path[len("/svc/"):]
    service, _, tail = rest.partition("/")
    if service not in UPSTREAMS:
        return None
    return service, "/" + tail


def fix_swagger(service: str, upstream_path: str, body: bytes, content_type: str) -> bytes:
    """
    Swagger UI и openapi.json содержат АБСОЛЮТНЫЕ пути ('/openapi.json'),
    которые за префиксом /svc/<service> ведут в никуда. Поправим их на лету,
    чтобы у учеников работала кнопка «Try it out».
    """
    prefix = f"/svc/{service}"
    clean_path = upstream_path.split("?", 1)[0]

    if clean_path in ("/docs", "/redoc"):
        return body.replace(b"'/openapi.json'", f"'{prefix}/openapi.json'".encode())

    if clean_path == "/openapi.json" and "json" in content_type:
        try:
            spec = json.loads(body)
        except ValueError:
            return body
        # servers указывает Swagger UI, куда на самом деле слать запросы
        spec["servers"] = [{"url": prefix, "description": "через шлюз стенда"}]
        return json.dumps(spec, ensure_ascii=False).encode("utf-8")

    return body


class GatewayHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIR), **kwargs)

    # ---- статика витрины -------------------------------------------------
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        pass

    def serve_index(self) -> None:
        """Отдать index.html, дописав в него метку «мы за шлюзом»."""
        html = (FRONTEND_DIR / "index.html").read_text(encoding="utf-8")
        html = html.replace("</head>", GATEWAY_MARKER, 1)
        payload = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    # ---- проксирование в сервисы ----------------------------------------
    def proxy(self, method: str) -> None:
        target = split_service(self.path)
        if target is None:
            self.send_error(404, "Unknown service prefix")
            return
        service, upstream_path = target

        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP_BY_HOP}

        try:
            response = client.request(
                method, UPSTREAMS[service] + upstream_path, content=body, headers=headers,
            )
        except httpx.HTTPError as error:
            payload = json.dumps({
                "error": {
                    "code": "SERVICE_UNAVAILABLE",
                    "message": f"Сервис {service} не отвечает: {error}",
                }
            }, ensure_ascii=False).encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        content = fix_swagger(
            service, upstream_path, response.content,
            response.headers.get("content-type", ""),
        )

        self.send_response(response.status_code)
        for key, value in response.headers.items():
            if key.lower() in HOP_BY_HOP:
                continue
            if key.lower() == "location":
                # Редирект внутри сервиса должен остаться внутри его префикса
                value = f"/svc/{service}{value}" if value.startswith("/") else value
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    # ---- маршрутизация ---------------------------------------------------
    def do_GET(self) -> None:
        if self.path.startswith("/svc/"):
            self.proxy("GET")
        elif self.path in ("/", "/index.html"):
            self.serve_index()
        else:
            super().do_GET()

    def do_HEAD(self) -> None:
        if self.path.startswith("/svc/"):
            self.proxy("HEAD")
        else:
            super().do_HEAD()

    def do_POST(self) -> None:
        self.proxy("POST")

    def do_PATCH(self) -> None:
        self.proxy("PATCH")

    def do_PUT(self) -> None:
        self.proxy("PUT")

    def do_DELETE(self) -> None:
        self.proxy("DELETE")

    def do_OPTIONS(self) -> None:
        self.proxy("OPTIONS")


if __name__ == "__main__":
    print("=" * 78)
    print(f"  ШЛЮЗ СТЕНДА: http://localhost:{PORT}")
    print("  Витрина, четыре сервиса и Swagger — под одним адресом.")
    print("  Этот адрес и отдают наружу (cloudflared / локальная сеть).")
    print("=" * 78)
    ThreadingHTTPServer(("0.0.0.0", PORT), GatewayHandler).serve_forever()

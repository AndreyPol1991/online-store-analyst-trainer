"""
Простейший веб-сервер для фронтенда.

ЗАЧЕМ ОН НУЖЕН:
Файл index.html можно открыть двойным кликом, но тогда браузер считает его
«локальным файлом» и запрещает запросы к сервисам (политика CORS).
Поэтому статику отдаёт маленький сервер — так же, как в реальных проектах
её отдаёт nginx.

Никакой логики здесь нет: фронтенд общается с бэкендом напрямую из браузера,
и это специально — чтобы в DevTools были видны настоящие запросы к сервисам
на портах 8001-8004.

Запуск:
    python frontend/server.py
"""

import os
import pathlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

FRONTEND_DIR = pathlib.Path(__file__).resolve().parent
PORT = int(os.getenv("FRONTEND_PORT", "8080"))


class FrontendHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIR), **kwargs)

    def end_headers(self):
        # Отключаем кеш: на занятии правки в файлах должны быть видны
        # сразу после обновления страницы, без Ctrl+F5.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        # Тише в консоли: запросы за картинками и стилями нам не интересны.
        pass


if __name__ == "__main__":
    print(f"Витрина магазина: http://localhost:{PORT}")
    ThreadingHTTPServer(("0.0.0.0", PORT), FrontendHandler).serve_forever()

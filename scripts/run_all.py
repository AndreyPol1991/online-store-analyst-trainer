"""
ЗАПУСК ВСЕГО СТЕНДА ОДНОЙ КОМАНДОЙ (без Docker для приложений).

    python scripts/run_all.py

Что делает: поднимает четыре сервиса и фронтенд, каждый — отдельным процессом,
и сводит их логи в одно окно с префиксом сервиса. Остановить — Ctrl+C.

БАЗА ДАННЫХ при этом должна быть запущена отдельно:
    docker compose up -d postgres

ЗАЧЕМ ТАК, А НЕ ВСЁ В DOCKER:
для занятия удобнее, когда сервисы работают локально с автоперезагрузкой:
поправили файл — сервис сам перезапустился, и можно сразу показать результат.
"""

import os
import pathlib
import signal
import subprocess
import sys
import threading
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]

# Цвета для консоли, чтобы логи четырёх сервисов не сливались в кашу.
COLORS = {
    "user-service": "\033[36m",       # голубой
    "product-service": "\033[32m",    # зелёный
    "inventory-service": "\033[33m",  # жёлтый
    "order-service": "\033[35m",      # фиолетовый
    "frontend": "\033[37m",           # серый
}
RESET = "\033[0m"

SERVICES = [
    ("user-service", 8001),
    ("product-service", 8002),
    ("inventory-service", 8003),
    ("order-service", 8004),
]


def python_executable() -> str:
    """Взять python из виртуального окружения, если оно есть."""
    venv_python = ROOT / ".venv" / ("Scripts" if os.name == "nt" else "bin") / (
        "python.exe" if os.name == "nt" else "python"
    )
    return str(venv_python) if venv_python.exists() else sys.executable


def stream_output(process: subprocess.Popen, name: str) -> None:
    """Читать вывод процесса и печатать его с префиксом имени сервиса."""
    color = COLORS.get(name, "")
    for line in process.stdout:  # type: ignore[union-attr]
        print(f"{color}[{name:<17}]{RESET} {line.rstrip()}", flush=True)


def main() -> None:
    python = python_executable()
    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT)
    env["PYTHONUNBUFFERED"] = "1"
    # Без этого на Windows русский текст в логах превращается в «кракозябры»:
    # дочерний процесс пишет в кодировке cp1251, а мы читаем UTF-8.
    env["PYTHONIOENCODING"] = "utf-8"

    processes: list[subprocess.Popen] = []

    print("=" * 78)
    print("  ЗАПУСК УЧЕБНОГО СТЕНДА «ОНЛАЙН-МАГАЗИН»")
    print("=" * 78)

    for name, port in SERVICES:
        command = [
            python, "-m", "uvicorn", "main:app",
            "--host", "0.0.0.0", "--port", str(port),
            "--app-dir", str(ROOT / "services" / name),
        ]
        process = subprocess.Popen(
            command, cwd=ROOT, env=env,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
        )
        processes.append(process)
        threading.Thread(target=stream_output, args=(process, name), daemon=True).start()
        time.sleep(0.4)

    frontend = subprocess.Popen(
        [python, str(ROOT / "frontend" / "server.py")],
        cwd=ROOT, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace", bufsize=1,
    )
    processes.append(frontend)
    threading.Thread(target=stream_output, args=(frontend, "frontend"), daemon=True).start()

    time.sleep(2.5)
    print()
    print("-" * 78)
    print("  ВИТРИНА МАГАЗИНА     http://localhost:8080")
    print()
    print("  Swagger по сервисам:")
    print("    user-service       http://localhost:8001/docs")
    print("    product-service    http://localhost:8002/docs")
    print("    inventory-service  http://localhost:8003/docs")
    print("    order-service      http://localhost:8004/docs")
    print()
    print("  Остановить: Ctrl+C")
    print("-" * 78)
    print()

    try:
        while True:
            time.sleep(1)
            for process in processes:
                if process.poll() is not None:
                    print(f"Процесс завершился с кодом {process.returncode}, останавливаем стенд")
                    raise KeyboardInterrupt
    except KeyboardInterrupt:
        print("\nОстанавливаем сервисы…")
        for process in processes:
            try:
                if os.name == "nt":
                    process.send_signal(signal.CTRL_BREAK_EVENT)
                process.terminate()
            except Exception:  # noqa: BLE001
                pass
        for process in processes:
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
        print("Готово.")


if __name__ == "__main__":
    main()

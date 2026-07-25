# =============================================================================
# ЗАПУСК СТЕНДА ОДНОЙ КОМАНДОЙ (Windows, PowerShell)
# =============================================================================
#   .\scripts\start.ps1
#
# Скрипт делает три вещи:
#   1. поднимает базу данных в Docker;
#   2. при первом запуске создаёт виртуальное окружение и ставит библиотеки;
#   3. запускает четыре сервиса и витрину.
# =============================================================================

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Переключаем консоль в UTF-8, иначе русские логи будут нечитаемыми
chcp 65001 > $null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "1/3 Поднимаем базу данных..." -ForegroundColor Cyan
docker compose up -d postgres
if ($LASTEXITCODE -ne 0) {
    Write-Host "Не удалось запустить Postgres. Проверьте, что Docker Desktop запущен." -ForegroundColor Red
    exit 1
}

Write-Host "2/3 Проверяем зависимости..." -ForegroundColor Cyan
if (-not (Test-Path ".venv")) {
    Write-Host "    Создаём виртуальное окружение (один раз)..."
    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install --quiet --upgrade pip
    .\.venv\Scripts\python.exe -m pip install --quiet -r requirements.txt
    Write-Host "    Библиотеки установлены."
}

Write-Host "3/3 Запускаем сервисы..." -ForegroundColor Cyan
.\.venv\Scripts\python.exe scripts\run_all.py

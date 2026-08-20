# =============================================================================
# ПОКАЗАТЬ СТЕНД УЧЕНИКАМ ЧЕРЕЗ ИНТЕРНЕТ
# =============================================================================
#   .\scripts\share.ps1
#
# Что происходит:
#   1. проверяем, что четыре сервиса запущены (их поднимает start.ps1);
#   2. поднимаем шлюз - он собирает витрину и все сервисы под ОДНИМ адресом;
#   3. открываем туннель Cloudflare и печатаем публичную ссылку.
#
# Ссылку отдаёте ученикам - им ничего устанавливать не нужно, открывается
# в любом браузере. Ссылка живёт, пока работает это окно: закрыли - доступ
# закрылся. При каждом запуске адрес НОВЫЙ.
#
# ВАЖНО: на стенде нет авторизации. Пока туннель открыт, зайти и создать
# заказ может любой, у кого есть ссылка. Не оставляйте его включённым на ночь.
# =============================================================================

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

chcp 65001 > $null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$gatewayPort = 8090

# --- 1. Живы ли сервисы --------------------------------------------------
Write-Host "1/3 Проверяем сервисы..." -ForegroundColor Cyan
foreach ($port in 8001, 8002, 8003, 8004) {
    try {
        Invoke-RestMethod -Uri "http://localhost:$port/health" -TimeoutSec 3 | Out-Null
    } catch {
        Write-Host "    Сервис на порту $port не отвечает." -ForegroundColor Red
        Write-Host "    Сначала запустите стенд в другом окне: .\scripts\start.ps1" -ForegroundColor Yellow
        exit 1
    }
}
Write-Host "    Все четыре сервиса на месте." -ForegroundColor Green

# --- 2. Шлюз -------------------------------------------------------------
Write-Host "2/3 Поднимаем шлюз на порту $gatewayPort..." -ForegroundColor Cyan
$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) { $python = "python" }

$gateway = Start-Process -FilePath $python -ArgumentList "scripts\gateway.py" `
    -WorkingDirectory $root -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2

try {
    Invoke-RestMethod -Uri "http://localhost:$gatewayPort/svc/order/health" -TimeoutSec 5 | Out-Null
    Write-Host "    Шлюз отвечает." -ForegroundColor Green
} catch {
    Write-Host "    Шлюз не поднялся. Запустите вручную: $python scripts\gateway.py" -ForegroundColor Red
    exit 1
}

# --- 3. Туннель ----------------------------------------------------------
Write-Host "3/3 Открываем туннель наружу..." -ForegroundColor Cyan

$cloudflared = @(
    "C:\Program Files (x86)\cloudflared\cloudflared.exe",
    "C:\Program Files\cloudflared\cloudflared.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $cloudflared) {
    $cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
}
if (-not $cloudflared) {
    Write-Host "    cloudflared не установлен. Поставьте один раз:" -ForegroundColor Red
    Write-Host "    winget install --id Cloudflare.cloudflared" -ForegroundColor Yellow
    Stop-Process -Id $gateway.Id -Force
    exit 1
}

$logFile = Join-Path $env:TEMP "stand-tunnel.log"
if (Test-Path $logFile) { Remove-Item $logFile -Force }

# --protocol http2 - принципиально: транспорт по умолчанию (QUIC, UDP 7844)
# часто режется провайдером или VPN, и туннель бесконечно переподключается.
$tunnel = Start-Process -FilePath $cloudflared `
    -ArgumentList "tunnel", "--url", "http://localhost:$gatewayPort", "--protocol", "http2", "--no-autoupdate" `
    -PassThru -WindowStyle Hidden -RedirectStandardError $logFile

$publicUrl = $null
foreach ($attempt in 1..40) {
    Start-Sleep -Seconds 1
    if (Test-Path $logFile) {
        $match = Select-String -Path $logFile -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" |
                 Select-Object -First 1
        if ($match) { $publicUrl = $match.Matches[0].Value; break }
    }
}

if (-not $publicUrl) {
    Write-Host "    Не удалось получить публичный адрес. Лог: $logFile" -ForegroundColor Red
    Stop-Process -Id $tunnel.Id -Force
    Stop-Process -Id $gateway.Id -Force
    exit 1
}

Write-Host ""
Write-Host ("=" * 78) -ForegroundColor Green
Write-Host "  ССЫЛКА ДЛЯ УЧЕНИКОВ" -ForegroundColor Green
Write-Host ""
Write-Host "  Витрина     $publicUrl" -ForegroundColor White
Write-Host ""
Write-Host "  Swagger по сервисам:"
Write-Host "    пользователи  $publicUrl/svc/user/docs"
Write-Host "    товары        $publicUrl/svc/product/docs"
Write-Host "    склад         $publicUrl/svc/inventory/docs"
Write-Host "    заказы        $publicUrl/svc/order/docs"
Write-Host ""
Write-Host "  Доступ закроется, когда вы нажмёте Ctrl+C в этом окне." -ForegroundColor Yellow
Write-Host ("=" * 78) -ForegroundColor Green
Write-Host ""

Set-Clipboard -Value $publicUrl -ErrorAction SilentlyContinue
Write-Host "Ссылка скопирована в буфер обмена. Ctrl+C - остановить." -ForegroundColor Cyan

try {
    while ($true) {
        Start-Sleep -Seconds 1
        if ($tunnel.HasExited) { Write-Host "Туннель закрылся." -ForegroundColor Red; break }
    }
} finally {
    Write-Host "Закрываем доступ..." -ForegroundColor Cyan
    foreach ($process in $tunnel, $gateway) {
        try { if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force } } catch {}
    }
    Write-Host "Готово. Стенд снова виден только вам." -ForegroundColor Green
}

# =============================================================================
# ПОКАЗАТЬ СТЕНД УЧЕНИКАМ ЧЕРЕЗ ИНТЕРНЕТ
# =============================================================================
#   .\scripts\share.ps1
#
# Что происходит:
#   1. проверяем, что четыре сервиса запущены (их поднимает start.ps1);
#   2. поднимаем шлюз - он собирает витрину и все сервисы под ОДНИМ адресом;
#   3. открываем туннель Cloudflare и печатаем публичную ссылку;
#   4. следим за туннелем и открываем новый, если старый отвалился.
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
# Именно 127.0.0.1, а не localhost: cloudflared сначала пробует IPv6 (::1),
# а шлюз слушает IPv4 - и туннель отвечает 502 при полностью живом стенде.
$gatewayUrl = "http://127.0.0.1:$gatewayPort"

function Test-Gateway {
    try {
        Invoke-RestMethod -Uri "$gatewayUrl/svc/order/health" -TimeoutSec 5 | Out-Null
        return $true
    } catch { return $false }
}

function Start-Gateway {
    $python = Join-Path $root ".venv\Scripts\python.exe"
    if (-not (Test-Path $python)) { $python = "python" }
    $process = Start-Process -FilePath $python -ArgumentList "scripts\gateway.py" `
        -WorkingDirectory $root -PassThru -WindowStyle Hidden
    foreach ($attempt in 1..15) {
        Start-Sleep -Seconds 1
        if (Test-Gateway) { return $process }
    }
    return $null
}

function Start-Tunnel {
    param([string]$Exe)

    $logFile = Join-Path $env:TEMP ("stand-tunnel-{0}.log" -f (Get-Date -Format "HHmmss"))
    $process = Start-Process -FilePath $Exe `
        -ArgumentList "tunnel", "--url", $gatewayUrl, "--protocol", "http2", "--no-autoupdate" `
        -PassThru -WindowStyle Hidden -RedirectStandardError $logFile

    foreach ($attempt in 1..40) {
        Start-Sleep -Seconds 1
        if (Test-Path $logFile) {
            $match = Select-String -Path $logFile -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" |
                     Select-Object -First 1
            if ($match) {
                return [pscustomobject]@{
                    Process = $process
                    Url     = $match.Matches[0].Value
                    Log     = $logFile
                }
            }
        }
    }
    try { if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force } } catch {}
    return $null
}

function Show-Link {
    param([string]$Url)

    Write-Host ""
    Write-Host ("=" * 78) -ForegroundColor Green
    Write-Host "  ССЫЛКА ДЛЯ УЧЕНИКОВ" -ForegroundColor Green
    Write-Host ""
    Write-Host "  Витрина     $Url" -ForegroundColor White
    Write-Host ""
    Write-Host "  Swagger по сервисам:"
    Write-Host "    пользователи  $Url/svc/user/docs"
    Write-Host "    товары        $Url/svc/product/docs"
    Write-Host "    склад         $Url/svc/inventory/docs"
    Write-Host "    заказы        $Url/svc/order/docs"
    Write-Host ""
    Write-Host "  Доступ закроется, когда вы нажмёте Ctrl+C в этом окне." -ForegroundColor Yellow
    Write-Host ("=" * 78) -ForegroundColor Green
    Write-Host ""

    # Буфер обмена - приятная мелочь, но он бывает занят другой программой,
    # и тогда Set-Clipboard бросает внешнее исключение. При $ErrorActionPreference
    # = "Stop" оно валит весь скрипт, а -ErrorAction его не перехватывает -
    # поэтому именно try/catch. Из-за этого однажды закрылся доступ для группы.
    try {
        Set-Clipboard -Value $Url
        Write-Host "Ссылка скопирована в буфер обмена. Ctrl+C - остановить." -ForegroundColor Cyan
    } catch {
        Write-Host "Скопируйте ссылку вручную (буфер обмена занят). Ctrl+C - остановить." -ForegroundColor Cyan
    }
}

# --- 1. Живы ли сервисы --------------------------------------------------
Write-Host "1/3 Проверяем сервисы..." -ForegroundColor Cyan
foreach ($port in 8001, 8002, 8003, 8004) {
    try {
        Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 3 | Out-Null
    } catch {
        Write-Host "    Сервис на порту $port не отвечает." -ForegroundColor Red
        Write-Host "    Сначала запустите стенд в другом окне: .\scripts\start.ps1" -ForegroundColor Yellow
        exit 1
    }
}
Write-Host "    Все четыре сервиса на месте." -ForegroundColor Green

# --- 2. Шлюз -------------------------------------------------------------
Write-Host "2/3 Поднимаем шлюз на порту $gatewayPort..." -ForegroundColor Cyan
$gateway = $null    # процесс шлюза - заполняется, только если запустили его мы

if (Test-Gateway) {
    Write-Host "    Шлюз уже работает - используем его." -ForegroundColor Green
} else {
    $gateway = Start-Gateway
    if (-not $gateway) {
        Write-Host "    Шлюз не поднялся. Запустите вручную и посмотрите ошибку:" -ForegroundColor Red
        Write-Host "    .\.venv\Scripts\python.exe scripts\gateway.py" -ForegroundColor Yellow
        exit 1
    }
    Write-Host "    Шлюз отвечает." -ForegroundColor Green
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
    if ($gateway) { Stop-Process -Id $gateway.Id -Force }
    exit 1
}

$tunnel = Start-Tunnel -Exe $cloudflared
if (-not $tunnel) {
    Write-Host "    Не удалось получить публичный адрес." -ForegroundColor Red
    if ($gateway) { Stop-Process -Id $gateway.Id -Force }
    exit 1
}

Show-Link -Url $tunnel.Url

# --- 4. Присмотр за туннелем ---------------------------------------------
# Временный туннель Cloudflare живёт не вечно: после разрыва связи или сна
# компьютера сервер забывает его, и cloudflared бесконечно стучится по уже
# несуществующему идентификатору - "Unauthorized: Tunnel not found". Процесс
# при этом жив, а ссылка молча не работает. Поэтому проверяем именно ссылку
# снаружи, а не факт "процесс запущен".
try {
    $failures = 0
    while ($true) {
        Start-Sleep -Seconds 30

        if (-not (Test-Gateway)) {
            Write-Host "Шлюз перестал отвечать, поднимаем заново..." -ForegroundColor Yellow
            $gateway = Start-Gateway
            if (-not $gateway) {
                Write-Host "Шлюз не поднялся - остановите скрипт и посмотрите, что со стендом." -ForegroundColor Red
                break
            }
        }

        $alive = $false
        if (-not $tunnel.Process.HasExited) {
            try {
                $probe = "{0}/svc/order/health" -f $tunnel.Url
                Invoke-WebRequest -Uri $probe -TimeoutSec 15 -UseBasicParsing | Out-Null
                $alive = $true
            } catch { $alive = $false }
        }

        if ($alive) { $failures = 0; continue }

        $failures++
        if ($failures -lt 2) { continue }   # одна осечка могла быть просто сетью

        Write-Host ""
        Write-Host "Туннель отвалился. Открываем новый..." -ForegroundColor Yellow
        try { if (-not $tunnel.Process.HasExited) { Stop-Process -Id $tunnel.Process.Id -Force } } catch {}

        $tunnel = Start-Tunnel -Exe $cloudflared
        if (-not $tunnel) {
            Write-Host "Не удалось открыть новый туннель." -ForegroundColor Red
            break
        }

        $failures = 0
        Write-Host "АДРЕС ИЗМЕНИЛСЯ - раздайте ученикам новую ссылку:" -ForegroundColor Yellow
        Show-Link -Url $tunnel.Url
    }
} catch [System.Management.Automation.RuntimeException] {
    # Любая неожиданная ошибка внутри присмотра не должна закрывать доступ
    # молча: пишем, что случилось, но туннель при этом уже не спасти -
    # выходим по-человечески, а не с непонятным стектрейсом на пол-экрана.
    Write-Host ""
    Write-Host "Сбой в присмотре за туннелем: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Запустите скрипт заново - стенд при этом продолжает работать." -ForegroundColor Yellow
} finally {
    Write-Host "Закрываем доступ..." -ForegroundColor Cyan
    try { if ($tunnel -and -not $tunnel.Process.HasExited) { Stop-Process -Id $tunnel.Process.Id -Force } } catch {}
    # Шлюз гасим только если поднимали его мы: он мог работать и до запуска.
    try { if ($gateway -and -not $gateway.HasExited) { Stop-Process -Id $gateway.Id -Force } } catch {}
    Write-Host "Готово. Стенд снова виден только вам." -ForegroundColor Green
}

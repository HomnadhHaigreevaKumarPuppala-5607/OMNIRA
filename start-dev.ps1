<#
.SYNOPSIS
  ZeroAI Omni - Unified One-Command Development Launcher for Windows.
.DESCRIPTION
  Checks prerequisites, verifies environment & port availability, starts Next.js + Shared API
  in a dedicated terminal window, detects Android devices for Flutter, and supports clean shutdown.
.USAGE
  .\start-dev.ps1            # Start all available ZeroAI Omni services
  .\start-dev.ps1 -Status    # Show running status
  .\start-dev.ps1 -Stop      # Stop all launcher-managed processes
#>
[CmdletBinding()]
param(
  [switch]$Stop,
  [switch]$Status,
  [switch]$NoBrowser,
  [switch]$NoFlutter,
  [int]$Port = 3000
)

$ErrorActionPreference = 'Stop'
$RootDir = $PSScriptRoot
$FrontendDir = Join-Path $RootDir 'frontend'
$MobileDir = Join-Path $RootDir 'mobile'
$AiServiceDir = Join-Path $RootDir 'ai-service'
$PidFile = Join-Path $RootDir '.zeroai-dev-pids.json'

function Write-Section($Title) {
  Write-Host ""
  Write-Host "=== $Title ===" -ForegroundColor Cyan
}

function Get-PortListenerPid([int]$TargetPort) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) { return [int]$conn.OwningProcess }
  } catch {}
  return $null
}

function Test-ZeroAiHealth([int]$TargetPort) {
  try {
    $resp = Invoke-WebRequest -Uri "http://localhost:$TargetPort/api/v1/health" -UseBasicParsing -TimeoutSec 3
    if ($resp.StatusCode -eq 200 -and $resp.Content -match 'zeroai-omni-api') {
      return ($resp.Content | ConvertFrom-Json)
    }
  } catch {}
  return $null
}

function Stop-ManagedProcesses {
  Write-Section "Stopping ZeroAI Omni Services"
  if (-not (Test-Path $PidFile)) {
    Write-Host "No active launcher PID file found ($PidFile)." -ForegroundColor Yellow
    return
  }
  $data = Get-Content $PidFile -Raw | ConvertFrom-Json
  foreach ($entry in $data.processes) {
    $procId = [int]$entry.pid
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($proc) {
      Write-Host "Stopping $($entry.name) (PID $procId)..." -ForegroundColor Yellow
      try {
        & taskkill /PID $procId /T /F | Out-Null
      } catch {
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
      }
    } else {
      Write-Host "$($entry.name) (PID $procId) is already stopped." -ForegroundColor DarkGray
    }
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  Write-Host "Shutdown complete." -ForegroundColor Green
}

function Show-Status {
  Write-Section "ZeroAI Omni Development Status"
  $listenerPid = Get-PortListenerPid $Port
  $health = Test-ZeroAiHealth $Port
  if ($health) {
    Write-Host "Web & Backend API : RUNNING on http://localhost:$Port (PID $listenerPid)" -ForegroundColor Green
    Write-Host "  Database        : $($health.database.status) (configured=$($health.database.configured))"
    Write-Host "  Nemotron AI     : configured=$($health.capabilities.nvidiaNimConfigured)"
  } elseif ($listenerPid) {
    Write-Host "Port $Port        : IN USE by PID $listenerPid (not ZeroAI Omni)" -ForegroundColor Red
  } else {
    Write-Host "Web & Backend API : STOPPED" -ForegroundColor Yellow
  }

  if (Test-Path $PidFile) {
    $data = Get-Content $PidFile -Raw | ConvertFrom-Json
    foreach ($entry in $data.processes) {
      $alive = [bool](Get-Process -Id ([int]$entry.pid) -ErrorAction SilentlyContinue)
      $state = if ($alive) { "RUNNING" } else { "STOPPED" }
      Write-Host "Tracked [$($entry.name)] PID $($entry.pid): $state"
    }
  }
}

if ($Stop) {
  Stop-ManagedProcesses
  exit 0
}

if ($Status) {
  Show-Status
  exit 0
}

Write-Section "1. Checking Prerequisites"
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
  Write-Host "ERROR: Node.js and npm are required. Install Node.js 20+ and retry." -ForegroundColor Red
  exit 1
}
Write-Host "Node.js : $(& node -v)" -ForegroundColor Green
Write-Host "npm     : $(& npm -v)" -ForegroundColor Green

$flutterCmd = Get-Command flutter -ErrorAction SilentlyContinue
$adbCmd = Get-Command adb -ErrorAction SilentlyContinue
if ($flutterCmd) {
  Write-Host "Flutter : $($flutterCmd.Source)" -ForegroundColor Green
} else {
  Write-Host "Flutter : Not found on PATH (Web + API will still launch; mobile skipped)." -ForegroundColor Yellow
}
if ($adbCmd) {
  Write-Host "ADB     : $($adbCmd.Source)" -ForegroundColor Green
} else {
  Write-Host "ADB     : Not found on PATH." -ForegroundColor Yellow
}

Write-Section "2. Checking Project & Environment"
if (-not (Test-Path (Join-Path $FrontendDir 'package.json'))) {
  Write-Host "ERROR: Could not find frontend\package.json in $FrontendDir" -ForegroundColor Red
  exit 1
}
$envLocal = Join-Path $FrontendDir '.env.local'
$envExample = Join-Path $FrontendDir '.env.example'
if (Test-Path $envLocal) {
  Write-Host "Env     : frontend\.env.local detected (secrets kept private)." -ForegroundColor Green
} else {
  Write-Host "Env     : frontend\.env.local not found; running in offline-first / in-memory dev mode." -ForegroundColor Yellow
  if (Test-Path $envExample) {
    Write-Host "          Tip: Copy frontend\.env.example to frontend\.env.local to enable Nemotron AI / PostgreSQL." -ForegroundColor DarkGray
  }
}

if (-not (Test-Path (Join-Path $FrontendDir 'node_modules'))) {
  Write-Host "Installing frontend dependencies (npm install)..." -ForegroundColor Yellow
  Push-Location $FrontendDir
  try {
    & npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
  } finally {
    Pop-Location
  }
}

$managedProcesses = @()
if (Test-Path $PidFile) {
  try {
    $existing = Get-Content $PidFile -Raw | ConvertFrom-Json
    foreach ($p in $existing.processes) {
      if (Get-Process -Id ([int]$p.pid) -ErrorAction SilentlyContinue) {
        $managedProcesses += $p
      }
    }
  } catch {}
}

Write-Section "3. Starting Next.js Web & Shared Backend API (Port $Port)"
$existingHealth = Test-ZeroAiHealth $Port
$portPid = Get-PortListenerPid $Port

if ($existingHealth) {
  Write-Host "ZeroAI Omni Web & API is ALREADY running on http://localhost:$Port (PID $portPid). Skipping duplicate start." -ForegroundColor Green
} elseif ($portPid) {
  Write-Host "ERROR: Port $Port is already occupied by another process (PID $portPid). Stop it or pass -Port <num>." -ForegroundColor Red
  exit 1
} else {
  $webCmd = "Set-Location '$FrontendDir'; npm run dev -- -p $Port"
  $webProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-Command", $webCmd) -PassThru
  $managedProcesses += @{ name = "nextjs-web-api"; pid = $webProc.Id; port = $Port }
  Write-Host "Launched Next.js + API terminal (PID $($webProc.Id)). Waiting for /api/v1/health..." -ForegroundColor Cyan

  $ready = $false
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 1
    $h = Test-ZeroAiHealth $Port
    if ($h) {
      $ready = $true
      $existingHealth = $h
      break
    }
  }
  if ($ready) {
    Write-Host "Web & Backend API READY at http://localhost:$Port" -ForegroundColor Green
  } else {
    Write-Host "WARNING: Server did not respond to /api/v1/health within 45s. Check the Next.js terminal window for errors." -ForegroundColor Yellow
  }
}

Write-Section "3b. Starting Local AI Service (FastAPI + Ollama/RAG on Port 8001)"
$pythonCmd = Get-Command python -ErrorAction SilentlyContinue
$aiPortPid = Get-PortListenerPid 8001
if ($aiPortPid) {
  Write-Host "Local AI Service already listening on http://127.0.0.1:8001 (PID $aiPortPid)." -ForegroundColor Green
} elseif ($pythonCmd -and (Test-Path (Join-Path $AiServiceDir 'main.py'))) {
  $aiCmd = "Set-Location '$AiServiceDir'; python -m uvicorn main:app --host 127.0.0.1 --port 8001"
  $aiProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-Command", $aiCmd) -PassThru
  $managedProcesses += @{ name = "local-ai-service"; pid = $aiProc.Id; port = 8001 }
  Write-Host "Launched Local AI Service terminal (PID $($aiProc.Id)) at http://127.0.0.1:8001" -ForegroundColor Cyan
} else {
  Write-Host "Python or ai-service\main.py not found - skipping Local AI Service." -ForegroundColor Yellow
}

Write-Section "4. Checking Android Device & Flutter App"
if ($NoFlutter) {
  Write-Host "Flutter launch skipped (-NoFlutter)." -ForegroundColor Yellow
} elseif (-not $flutterCmd) {
  Write-Host "Flutter SDK not installed on PATH - skipping mobile launch." -ForegroundColor Yellow
} elseif (-not (Test-Path (Join-Path $MobileDir 'pubspec.yaml'))) {
  Write-Host "mobile\pubspec.yaml not found - skipping mobile launch." -ForegroundColor Yellow
} else {
  $devicesOut = if ($adbCmd) { & adb devices 2>$null } else { @() }
  $connected = $devicesOut | Where-Object { $_ -match "\tdevice$" }
  if ($connected) {
    $alreadyFlutter = $managedProcesses | Where-Object { $_.name -eq "flutter-app" }
    if ($alreadyFlutter) {
      Write-Host "Flutter process already tracked (PID $($alreadyFlutter.pid)). Skipping duplicate launch." -ForegroundColor Green
    } else {
      $flutterCmdStr = "Set-Location '$MobileDir'; flutter pub get; flutter run"
      $flutterProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-Command", $flutterCmdStr) -PassThru
      $managedProcesses += @{ name = "flutter-app"; pid = $flutterProc.Id }
      Write-Host "Launched Flutter app terminal (PID $($flutterProc.Id))." -ForegroundColor Green
    }
  } else {
    Write-Host "No Android device or emulator detected via 'adb devices'." -ForegroundColor Yellow
    Write-Host "Start an Android emulator or connect a USB-debugging device, then re-run .\start-dev.ps1." -ForegroundColor DarkGray
  }
}

$pidState = @{
  updatedAt = (Get-Date).ToString("o")
  processes = $managedProcesses
}
$pidState | ConvertTo-Json -Depth 4 | Set-Content -Path $PidFile -Encoding UTF8

Write-Section "ZeroAI Omni Ready"
Write-Host "Website Home    : http://localhost:$Port/" -ForegroundColor White
Write-Host "KrishiAI        : http://localhost:$Port/krishi" -ForegroundColor Green
Write-Host "AapdaSOS        : http://localhost:$Port/aapda" -ForegroundColor Yellow
Write-Host "SwasthyaPocket  : http://localhost:$Port/swasthya" -ForegroundColor Cyan
Write-Host "VidyaMesh       : http://localhost:$Port/vidya" -ForegroundColor Magenta
Write-Host "API Health      : http://localhost:$Port/api/v1/health" -ForegroundColor White
Write-Host "Platform Status : http://localhost:$Port/api/v1/platform/overview" -ForegroundColor White
Write-Host ""
Write-Host "To check status : .\start-dev.ps1 -Status" -ForegroundColor DarkGray
Write-Host "To stop all     : .\start-dev.ps1 -Stop   (or: npm run stop:all)" -ForegroundColor DarkGray

if (-not $NoBrowser -and $existingHealth) {
  Start-Process "http://localhost:$Port" | Out-Null
}

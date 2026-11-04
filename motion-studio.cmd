@echo off
setlocal
set "MOTION_STUDIO_LAUNCHER=%~f0"
pwsh.exe -NoProfile -Command "$text = [IO.File]::ReadAllText($env:MOTION_STUDIO_LAUNCHER); & ([scriptblock]::Create(($text -split '(?m)^# POWERSHELL\r?$', 2)[1]))"
exit /b %errorlevel%
# POWERSHELL
$ErrorActionPreference = 'Stop'
$studioRoot = Split-Path -Parent $env:MOTION_STUDIO_LAUNCHER
$studioFiles = Join-Path $studioRoot 'studio'
$studioRun = Join-Path $studioRoot 'run'
$studioNode = (Get-Command node.exe -ErrorAction Stop).Source
$studioModeFile = Join-Path $studioRun 'launcher-mode.txt'
New-Item -ItemType Directory -Path $studioRun -Force | Out-Null

function Read-CloudConnection {
    $file = Join-Path $studioRun 'connection.json'
    if (Test-Path -LiteralPath $file) { return Get-Content -LiteralPath $file -Raw | ConvertFrom-Json }
}

function Test-Port($port) {
    $client = [Net.Sockets.TcpClient]::new()
    try { return $client.ConnectAsync('127.0.0.1', [int]$port).Wait(700) -and $client.Connected }
    catch { return $false }
    finally { $client.Dispose() }
}

function Test-Library($port) {
    try {
        $response = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/studio-library" -TimeoutSec 30
        return $null -ne $response.jobs
    } catch { return $false }
}

function Start-StudioProcess($script, $directory, $log, $settings) {
    $previous = @{}
    try {
        foreach ($name in $settings.Keys) {
            $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
            [Environment]::SetEnvironmentVariable($name, $settings[$name], 'Process')
        }
        $options = @{
            FilePath = $studioNode
            ArgumentList = $script
            WorkingDirectory = $directory
            WindowStyle = 'Hidden'
            RedirectStandardOutput = Join-Path $studioRun "$log.stdout.log"
            RedirectStandardError = Join-Path $studioRun "$log.stderr.log"
            PassThru = $true
        }
        return Start-Process @options
    } finally {
        foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    }
}

function Start-LocalStudio {
    $common = @{
        MOTION_CHAT_OUTPUT = Join-Path $studioRoot 'library'
        DEEPSEEK_API_KEY = ''
    }
    foreach ($service in @(
        @{ Script = 'studio-library-server.js'; Port = 3134; Name = 'local-library'; Settings = @{ MOTION_STUDIO_LIBRARY_PORT = '3134' } },
        @{ Script = 'motion-chat-mcp.mjs'; Port = 3133; Name = 'local-mcp'; Settings = @{ MOTION_CHAT_PORT = '3133'; MOTION_CHAT_ASSET_ORIGIN = 'http://127.0.0.1:3133' } }
    )) {
        if (Test-Port $service.Port) { continue }
        $settings = $common.Clone()
        foreach ($name in $service.Settings.Keys) { $settings[$name] = $service.Settings[$name] }
        $process = Start-StudioProcess $service.Script $studioFiles $service.Name $settings
        $process.Id | Set-Content -LiteralPath (Join-Path $studioRun "$($service.Name).pid")
        for ($i = 0; $i -lt 60 -and -not (Test-Port $service.Port); $i++) {
            if ($process.HasExited) { throw "$($service.Name) could not start. Check its log in the run folder." }
            Start-Sleep -Milliseconds 500
        }
        if (-not (Test-Port $service.Port)) { throw "$($service.Name) is still starting. Select Local again shortly." }
    }
    if (-not (Test-Library 3134)) { throw 'The local library is not ready. Check run/local-library.stderr.log.' }
    'local' | Set-Content -LiteralPath $studioModeFile
    Write-Host ''
    Write-Host 'Local library: http://127.0.0.1:3134/'
    Write-Host 'Local MCP:     http://127.0.0.1:3133/mcp'
}

function Start-CloudStudio {
    $cloud = Read-CloudConnection
    if (-not $cloud -or -not (Test-Port $cloud.gatewayPort)) {
        $process = Start-StudioProcess 'start-cloud.cjs' $studioRoot 'launcher-cloud' @{}
        Write-Host 'Starting Cloudflare Tunnel...'
        for ($i = 0; $i -lt 120; $i++) {
            Start-Sleep -Milliseconds 500
            $cloud = Read-CloudConnection
            if ($cloud.status -eq 'running' -and (Test-Port $cloud.gatewayPort)) { break }
            if ($process.HasExited) { throw 'Cloudflare could not start. Check run/launcher-cloud.stderr.log.' }
        }
    }
    if (-not $cloud -or $cloud.status -ne 'running' -or -not (Test-Port $cloud.mcpPort) -or -not (Test-Library $cloud.libraryPort)) {
        throw 'Cloudflare services are not ready. Check the logs in the run folder.'
    }
    'cloud' | Set-Content -LiteralPath $studioModeFile
    Write-Host ''
    Write-Host "Cloud library: $($cloud.libraryUrl)"
    Write-Host "Cloud MCP:     $($cloud.mcpUrl)"
}

function Open-StudioLibrary {
    $mode = if (Test-Path -LiteralPath $studioModeFile) { (Get-Content -LiteralPath $studioModeFile -Raw).Trim() } else { '' }
    $cloud = Read-CloudConnection
    if ($mode -eq 'cloud' -and $cloud.status -eq 'running' -and (Test-Port $cloud.gatewayPort)) {
        $url = $cloud.libraryUrl
    } elseif (Test-Library 3134) {
        $url = 'http://127.0.0.1:3134/'
    } elseif ($cloud.status -eq 'running' -and (Test-Port $cloud.gatewayPort)) {
        $url = $cloud.libraryUrl
    } else { throw 'Choose 1 or 2 to start Motion Studio first.' }
    Start-Process -FilePath $url
    Write-Host "Opened $url"
}

while ($true) {
    Write-Host ''
    Write-Host 'Motion Studio'
    Write-Host '1. Start Cloudflare Tunnel'
    Write-Host '2. Local'
    Write-Host '3. Open library page'
    Write-Host '0. Exit'
    $choice = Read-Host 'Choose'
    if ($choice -eq '0' -or $null -eq $choice) { break }
    try {
        switch ($choice.Trim()) {
            '1' { Start-CloudStudio }
            '2' { Start-LocalStudio }
            '3' { Open-StudioLibrary }
            default { Write-Host 'Choose 1, 2, 3 or 0.' }
        }
    } catch { Write-Host $_.Exception.Message -ForegroundColor Red }
}

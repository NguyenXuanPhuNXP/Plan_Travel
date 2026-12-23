$ErrorActionPreference = 'Stop'
$pythonExe = $env:AI_V2_PYTHON
if (-not $pythonExe) {
    $pythonCandidates = @(
        (Join-Path $env:TEMP 'plantravel-ai-v2\Scripts\python.exe'),
        (Join-Path $env:USERPROFILE 'AppData\Local\Temp\tttrainvenv\Scripts\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Temp\tttrainvenv\Scripts\python.exe')
    )
    $pythonExe = $pythonCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
if ([string]::IsNullOrWhiteSpace($pythonExe) -or -not (Test-Path -LiteralPath $pythonExe)) { throw "Không tìm thấy Python AI v2. Xem ai_v2/README.md để tạo môi trường local." }
$serviceRoot = Split-Path -Parent $PSScriptRoot
Set-Location $serviceRoot
$env:PYTHONPATH = $serviceRoot
& $pythonExe -m uvicorn ai_v2.app:app --host 127.0.0.1 --port 8002

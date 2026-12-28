$ErrorActionPreference = 'Stop'
$pythonCandidates = @()
if ($env:AI_V2_PYTHON) { $pythonCandidates += $env:AI_V2_PYTHON }
$pythonCandidates += @(
    (Join-Path $env:TEMP 'plantravel-ai-v2\Scripts\python.exe'),
    (Join-Path $env:USERPROFILE 'AppData\Local\Temp\tttrainvenv\Scripts\python.exe'),
    (Join-Path $env:LOCALAPPDATA 'Temp\tttrainvenv\Scripts\python.exe')
)

$pythonExe = $null
$environmentErrors = @()
foreach ($candidate in ($pythonCandidates | Where-Object { $_ } | Select-Object -Unique)) {
    if (-not (Test-Path -LiteralPath $candidate)) { continue }
    $runtimeCheck = & $candidate -c 'import fastapi, uvicorn, anyio; from anyio._core._sockets import convert_ipv6_sockaddr' 2>&1
    if ($LASTEXITCODE -eq 0) {
        $pythonExe = $candidate
        break
    }
    $environmentErrors += "$candidate`: $runtimeCheck"
}

if (-not $pythonExe) {
    $details = if ($environmentErrors.Count) { " Chi tiết: $($environmentErrors -join ' | ')" } else { '' }
    throw "Không tìm thấy môi trường Python AI v2 hợp lệ. Hãy tạo lại môi trường tại `$env:TEMP\plantravel-ai-v2 và cài backend/python_service/ai_v2/requirements.txt. `$env:AI_V2_PYTHON có thể dùng để chỉ định Python khác.$details"
}
$serviceRoot = Split-Path -Parent $PSScriptRoot
Set-Location $serviceRoot
$env:PYTHONPATH = $serviceRoot
& $pythonExe -m uvicorn ai_v2.app:app --host 127.0.0.1 --port 8002

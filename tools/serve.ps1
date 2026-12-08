# A small web server for previewing the clock locally. Serves the project folder on this computer only.
param([int]$Port = 8000)
$ErrorActionPreference = "Stop"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$types = @{ ".html" = "text/html"; ".js" = "text/javascript"; ".css" = "text/css"; ".json" = "application/json"; ".svg" = "image/svg+xml"; ".png" = "image/png"; ".ico" = "image/x-icon" }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() }
catch { Write-Host "Could not use port $Port (is another copy running?). Try: serve.bat 9000"; exit 1 }

Write-Host "Clock running at http://localhost:$Port/   Close this window to stop."
Write-Host "Add ?db=YOUR_FIREBASE_URL&key=YOUR_KEY to the address to sync."
Start-Process "http://localhost:$Port/"

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $response = $context.Response
  try {
    $relative = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart("/")
    if (-not $relative) { $relative = "index.html" }
    $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
    $inside = $file.StartsWith($root.TrimEnd("\", "/") + [IO.Path]::DirectorySeparatorChar)
    $hidden = $relative -match '(^|/)\.'
    if ($inside -and -not $hidden -and (Test-Path -LiteralPath $file -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $type = $types[[IO.Path]::GetExtension($file).ToLower()]
      if (-not $type) { $type = "application/octet-stream" }
      $response.ContentType = "$type; charset=utf-8"
      $response.Headers.Add("Cache-Control", "no-cache")
      $response.ContentLength64 = $bytes.Length
      $response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $response.StatusCode = 404 }
  } catch { Write-Host $_.Exception.Message }
  finally { try { $response.Close() } catch {} }
}

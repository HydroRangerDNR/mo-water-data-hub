<#
  Missouri Water Data Hub: offline copy, small web server for Windows
  computers that do not have Python.

  What it is: a small web server written in Windows PowerShell, which is
  part of Windows (nothing to install). It hands the hub's files (the
  "site" folder) to the web browser on this same computer. Web browsers
  will not run the hub straight from files on disk, so a server like this
  is needed, even offline. It does the same job as serve_offline.py, which
  "Start Water Data Hub.bat" uses instead when Python is installed.

  Safety:
    - It answers only this computer: it listens on "localhost", which
      other computers cannot reach. (Windows lets an ordinary user, with no
      administrator rights, run a server on localhost.)
    - It only hands out files from the site folder. It cannot change,
      upload or delete anything, and it never lists the folder's contents.
    - It refuses requests made under any web address other than this
      computer's own, so a website cannot use it.
    - Nothing is sent anywhere. Closing the window stops it.

  The background map file is large (about 180 MB), so the map asks for it
  in small pieces ("range requests", HTTP status 206); this server answers
  those.

  How it is started: "Start Water Data Hub.bat" runs
      powershell -NoProfile -ExecutionPolicy Bypass -File server\serve_offline.ps1 -Open
  "-ExecutionPolicy Bypass" lets this one script run, in that window only;
  it does not change any setting on the computer.

  To stop it: close its window, or press Ctrl+C in it.
#>

param(
  # The first port to try; if another program uses it, the next ones are tried.
  [int]$Port = 8765,
  # Open the hub in the default web browser once the server is running.
  [switch]$Open
)

$ErrorActionPreference = 'Stop'

# The hub's files: the "site" folder next to the folder this script is in.
$site = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\site'))
if (-not (Test-Path -LiteralPath (Join-Path $site 'index.html'))) {
  Write-Host "Could not find the hub's files (no index.html in $site)."
  exit 1
}

# The type of each kind of file, so the browser knows how to read it.
$fileTypes = @{
  '.html'        = 'text/html; charset=utf-8'
  '.css'         = 'text/css; charset=utf-8'
  '.js'          = 'text/javascript; charset=utf-8'
  '.mjs'         = 'text/javascript; charset=utf-8'
  '.json'        = 'application/json'
  '.geojson'     = 'application/geo+json'
  '.webmanifest' = 'application/manifest+json'
  '.wasm'        = 'application/wasm'
  '.zip'         = 'application/zip'
  '.py'          = 'text/plain; charset=utf-8'
  '.txt'         = 'text/plain; charset=utf-8'
  '.md'          = 'text/plain; charset=utf-8'
  '.svg'         = 'image/svg+xml'
  '.png'         = 'image/png'
  '.ico'         = 'image/x-icon'
  '.woff2'       = 'font/woff2'
  '.pmtiles'     = 'application/octet-stream'
}

# ---- Start on the first free port ---------------------------------------------
$listener = $null
for ($candidate = $Port; $candidate -lt $Port + 20; $candidate++) {
  $attempt = New-Object System.Net.HttpListener
  $attempt.Prefixes.Add("http://localhost:$candidate/")
  try {
    $attempt.Start()
    $listener = $attempt
    $Port = $candidate
    break
  } catch {
    $attempt.Close()  # in use: try the next port
  }
}
if ($null -eq $listener) {
  Write-Host "Could not start: ports $Port to $($Port + 19) are all in use."
  exit 1
}

$address = "http://localhost:$Port/"
Write-Host ''
Write-Host '  Missouri Water Data Hub is running on this computer at'
Write-Host "      $address"
Write-Host ''
Write-Host '  Your web browser should open it now. If it does not, copy the address'
Write-Host '  above into your web browser.'
Write-Host ''
Write-Host '  Keep this window open while you use the hub.'
Write-Host '  To stop: close this window, or press Ctrl+C.'
Write-Host ''
if ($Open) { Start-Process $address }

# ---- Answer one request ----------------------------------------------------------
function Send-Answer($context) {
  $request = $context.Request
  $response = $context.Response
  # Every answer: check back each time, never guess file types, and say the
  # data are an offline copy (the page then reads "Offline: data as of").
  $response.AddHeader('Cache-Control', 'no-cache')
  $response.AddHeader('X-Content-Type-Options', 'nosniff')
  $response.AddHeader('X-Hub-Offline-Copy', '1')

  # Only requests made to this computer's own address (a website cannot
  # use this server by pointing its own web address at this computer).
  if (@('localhost', '127.0.0.1') -notcontains $request.Url.Host) {
    $response.StatusCode = 403
    $response.Close()
    return
  }

  if ($request.HttpMethod -ne 'GET' -and $request.HttpMethod -ne 'HEAD') {
    $response.StatusCode = 405
    $response.Close()
    return
  }

  # The file asked for, inside the site folder only. A folder address
  # (ending in "/") means its index.html page.
  $path = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
  if ($path.EndsWith('/')) { $path = $path + 'index.html' }
  $relative = $path.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
  $full = [System.IO.Path]::GetFullPath((Join-Path $site $relative))
  $inside = $full.StartsWith($site + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)
  if (-not $inside -or -not [System.IO.File]::Exists($full)) {
    $response.StatusCode = 404
    $response.Close()
    return
  }

  # The whole file, or only the bytes asked for ("Range: bytes=START-END",
  # "bytes=START-" or "bytes=-COUNT"; several ranges at once get the whole file).
  $size = (New-Object System.IO.FileInfo $full).Length
  $start = [int64]0
  $end = [int64]($size - 1)
  $status = 200
  $range = $request.Headers['Range']
  if ($range -and ($range.Trim() -match '^bytes=(\d*)-(\d*)$') -and ($Matches[1] -ne '' -or $Matches[2] -ne '')) {
    $status = 206
    if ($Matches[1] -eq '') {
      $count = [int64]$Matches[2]
      $start = [Math]::Max([int64]0, $size - $count)
      if ($count -eq 0) { $start = $size }
    } else {
      $start = [int64]$Matches[1]
      if ($Matches[2] -ne '') { $end = [Math]::Min([int64]$Matches[2], [int64]($size - 1)) }
    }
    if ($start -ge $size -or $end -lt $start) {
      $response.StatusCode = 416
      $response.AddHeader('Content-Range', "bytes */$size")
      $response.ContentLength64 = 0
      $response.Close()
      return
    }
  }

  $extension = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
  $type = $fileTypes[$extension]
  if (-not $type) { $type = 'application/octet-stream' }
  $length = [int64]($end - $start + 1)
  $response.StatusCode = $status
  $response.ContentType = $type
  $response.AddHeader('Accept-Ranges', 'bytes')
  if ($status -eq 206) { $response.AddHeader('Content-Range', "bytes $start-$end/$size") }
  $response.ContentLength64 = $length
  if ($request.HttpMethod -eq 'HEAD') {
    $response.Close()
    return
  }

  # Send the bytes, 64 KB at a time.
  $file = [System.IO.File]::Open($full, 'Open', 'Read', 'ReadWrite')
  try {
    [void]$file.Seek($start, [System.IO.SeekOrigin]::Begin)
    $buffer = New-Object byte[] 65536
    $left = $length
    while ($left -gt 0) {
      $read = $file.Read($buffer, 0, [int][Math]::Min([int64]$buffer.Length, $left))
      if ($read -le 0) { break }
      $response.OutputStream.Write($buffer, 0, $read)
      $left -= $read
    }
  } finally {
    $file.Dispose()
    $response.OutputStream.Close()
    $response.Close()
  }
}

# ---- Wait for requests until the window is closed or Ctrl+C is pressed -----------
try {
  while ($listener.IsListening) {
    # Wait half a second at a time, so Ctrl+C can stop the server.
    $pending = $listener.BeginGetContext($null, $null)
    while (-not $pending.AsyncWaitHandle.WaitOne(500)) { }
    $context = $listener.EndGetContext($pending)
    try {
      Send-Answer $context
    } catch {
      # The browser stopped waiting (for example the map moved on): drop it.
      try { $context.Response.Abort() } catch { }
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
  Write-Host '  Stopped.'
}

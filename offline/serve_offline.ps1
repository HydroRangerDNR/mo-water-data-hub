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

  Plate 8, Drawdown, is not in the offline copy (it needs an internet
  connection). Any address under /drawdown/ for a file that is not in the
  site folder gets a short page that says so ($drawdownNotice), instead of
  a bare "404 File not found".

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

# ---- Plate 8, Drawdown: not in the offline copy -------------------------------
# The page given for Plate 8's addresses. It is the same page, word for
# word, as DRAWDOWN_NOTICE in serve_offline.py, with the drawdown tool's
# draft sentence (offline/tests/test_drawdown_excluded.py compares them).
# A literal here-string: nothing inside it is read as PowerShell.
$drawdownNotice = @'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plate 8. Drawdown (draft) | Missouri Water Data Hub</title>
<style>
@font-face { font-family: "Archivo"; src: url("/fonts/archivo-latin.woff2") format("woff2"); font-weight: 100 900; }
body { margin: 0; background: #EEF1F4; color: #1A2B42; font: 16px/1.5 "Archivo", system-ui, sans-serif; }
main { max-width: 36rem; margin: 48px auto; padding: 24px 32px 32px; background: #FFFFFF; border-top: 4px solid #F2A900; }
.kicker { margin: 0; color: #4A5869; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }
h1 { margin: 8px 0 16px; color: #1E3A62; font-size: 28px; line-height: 1.2; }
.lead { font-size: 18px; font-weight: 600; }
.draft { padding: 12px 16px; background: #F5E4DC; color: #7A1D14; font-weight: 600; }
a { color: #005A92; }
a:focus-visible { outline: 3px solid #005A92; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<p class="kicker">Missouri Water Data Hub</p>
<h1>Plate 8. Drawdown</h1>
<p class="lead">Drawdown needs an internet connection; not available offline.</p>
<p>This offline copy of the hub has every plate except this one: the drawdown tool and its data are not in it. Plate 8 and section 7.4 of the Site survey work only on the website, with an internet connection.</p>
<p class="draft">DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.</p>
<p><a href="/index.html">Back to the Water Data Hub</a></p>
</main>
</body>
</html>
'@
# Its own security policy: its inline style and this site's font only.
$drawdownPolicy = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'"

# True for an address in Plate 8's folder: "/drawdown", "/drawdown/" and
# everything under it, in any capitalization (as Windows treats folders).
function Test-Drawdown($path) {
  return ($path -ieq '/drawdown') -or $path.StartsWith('/drawdown/', [System.StringComparison]::OrdinalIgnoreCase)
}

# The Plate 8 notice. Status 404: the files are not in this copy, so a
# script or data request for one fails plainly too, while a visitor who
# opens Plate 8 reads why.
function Send-DrawdownNotice($request, $response) {
  $body = [System.Text.Encoding]::UTF8.GetBytes($drawdownNotice)
  $response.StatusCode = 404
  $response.ContentType = 'text/html; charset=utf-8'
  $response.AddHeader('Content-Security-Policy', $drawdownPolicy)
  $response.ContentLength64 = $body.Length
  if ($request.HttpMethod -ne 'HEAD') {
    $response.OutputStream.Write($body, 0, $body.Length)
    $response.OutputStream.Close()
  }
  $response.Close()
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
  if ($inside -and (Test-Drawdown $path) -and -not [System.IO.File]::Exists($full)) {
    # Plate 8 is not in this copy: say so, instead of a bare 404.
    Send-DrawdownNotice $request $response
    return
  }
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

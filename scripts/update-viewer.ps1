[CmdletBinding()]
param([string]$InstallRoot = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Owner = 'VeloraTech'
$Repository = 'GLB-Viewer'
$Branch = 'main'
$UserRoot = Join-Path $env:LOCALAPPDATA 'GLBViewer'
$UpdateRoot = Join-Path $UserRoot 'updates'
$ActivePath = Join-Path $UpdateRoot 'active-update.txt'
$LogPath = Join-Path $UserRoot 'viewer-updater.log'
$DownloadTimeoutSec = 20
$MaxAttempts = 2
$MaxUpdateSeconds = 240
$UpdateClock = [System.Diagnostics.Stopwatch]::StartNew()
New-Item -ItemType Directory -Force -Path $UpdateRoot | Out-Null

function Write-UpdateLog([string]$Message) {
  Add-Content -LiteralPath $LogPath -Value "$(Get-Date -Format o) $Message"
}

function Get-ErrorSummary($ErrorRecord) {
  if ($null -eq $ErrorRecord.Exception) { return [string]$ErrorRecord }
  $message = $ErrorRecord.Exception.Message
  if ($ErrorRecord.Exception.Response -and $ErrorRecord.Exception.Response.StatusCode) {
    $message += " (HTTP $([int]$ErrorRecord.Exception.Response.StatusCode))"
  }
  return $message
}

function Get-GitBlobHash([string]$Path) {
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $header = [System.Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)`0")
  $sha1 = [System.Security.Cryptography.SHA1]::Create()
  try {
    $null = $sha1.TransformBlock($header, 0, $header.Length, $null, 0)
    $null = $sha1.TransformFinalBlock($bytes, 0, $bytes.Length)
    return ([System.BitConverter]::ToString($sha1.Hash) -replace '-', '').ToLowerInvariant()
  } finally {
    $sha1.Dispose()
  }
}

function Invoke-UpdateDownload([string]$Uri, [string]$Destination, [string]$Asset) {
  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    if ($UpdateClock.Elapsed.TotalSeconds -ge $MaxUpdateSeconds) {
      throw "Overall update time budget reached before downloading $Asset."
    }
    if (Test-Path -LiteralPath $Destination) {
      Remove-Item -LiteralPath $Destination -Force
    }
    try {
      Write-UpdateLog "Downloading $Asset (attempt $attempt/$MaxAttempts)."
      Invoke-WebRequest -Uri $Uri -OutFile $Destination -Headers @{ 'User-Agent' = 'GLB-Viewer-Updater' } -TimeoutSec $DownloadTimeoutSec -UseBasicParsing
      Write-UpdateLog "Downloaded $Asset ($((Get-Item -LiteralPath $Destination).Length) bytes)."
      return
    } catch {
      $reason = Get-ErrorSummary $_
      if (Test-Path -LiteralPath $Destination) {
        Remove-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
      }
      Write-UpdateLog "Download failed for $Asset on attempt $attempt/$MaxAttempts. $reason"
      if ($attempt -ge $MaxAttempts) { throw "Could not download $Asset after $MaxAttempts attempts. $reason" }
      Start-Sleep -Seconds 2
    }
  }
}

$UpdateMutex = [System.Threading.Mutex]::new($false, 'Local\GLBViewerUpdater')
$HasUpdateMutex = $false
try {
  $HasUpdateMutex = $UpdateMutex.WaitOne(0)
} catch [System.Threading.AbandonedMutexException] {
  $HasUpdateMutex = $true
}
if (-not $HasUpdateMutex) {
  Write-UpdateLog 'Another viewer update is already running; skipping this launch.'
  $UpdateMutex.Dispose()
  exit 0
}

try {
  $headers = @{ 'User-Agent' = 'GLB-Viewer-Updater'; 'Accept' = 'application/vnd.github+json' }
  Write-UpdateLog 'Checking GitHub for viewer updates.'
  $commit = Invoke-RestMethod -Uri "https://api.github.com/repos/$Owner/$Repository/commits/$Branch" -Headers $headers -TimeoutSec 15
  $commitSha = [string]$commit.sha
  if ($commitSha -notmatch '^[0-9a-f]{40}$') { throw 'GitHub returned an invalid commit SHA.' }
  $commitTimestamp = [DateTimeOffset]::Parse([string]$commit.commit.committer.date).ToUnixTimeSeconds()
  $installedCommit = ''
  if (Test-Path -LiteralPath $ActivePath) { $installedCommit = (Get-Content -LiteralPath $ActivePath -Raw).Trim() }
  $bundleRoot = Join-Path $UpdateRoot $commitSha
  $bundleVersionPath = Join-Path $bundleRoot 'bundle-version.txt'
  if ($installedCommit -eq $commitSha -and (Test-Path -LiteralPath $bundleRoot) -and (Test-Path -LiteralPath $bundleVersionPath)) {
    $bundleVersion = (Get-Content -LiteralPath $bundleVersionPath -Raw).Trim()
    $expectedBundleVersion = "$commitSha`n$commitTimestamp"
    if ($bundleVersion -eq $expectedBundleVersion) {
      Write-UpdateLog "Viewer bundle is already current and has a valid version marker ($commitSha)."
      exit 0
    }
  }

  if ($installedCommit -eq $commitSha) {
    Write-UpdateLog "Cached viewer bundle $commitSha is missing or has an invalid version marker; rebuilding it before activation."
  } else {
    Write-UpdateLog "Update available: $installedCommit -> $commitSha."
  }
  # The commit's own tree is the manifest: every file is verified against its git
  # blob hash, so there is no hand-kept asset list or content heuristic to drift.
  $tree = Invoke-RestMethod -Uri "https://api.github.com/repos/$Owner/$Repository/git/trees/$($commitSha)?recursive=1" -Headers $headers -TimeoutSec 15
  if ($tree.truncated) { throw 'GitHub returned a truncated file list.' }
  $assets = @($tree.tree | Where-Object {
    $_.type -eq 'blob' -and $_.path -match '^(app/|three/|sample/|mcp-server\.mjs$|mcp-http-server\.mjs$)' -and $_.path -notmatch '(^|/)\.\.(/|$)'
  })
  if (-not ($assets | Where-Object { $_.path -eq 'app/viewer.html' })) { throw "Commit $commitSha has no built viewer (app/viewer.html)." }

  $stageRoot = Join-Path $UpdateRoot ('.staging-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
  try {
    foreach ($entry in $assets) {
      $asset = [string]$entry.path
      $destination = Join-Path $stageRoot $asset
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
      $uri = "https://raw.githubusercontent.com/$Owner/$Repository/$commitSha/$asset"
      Invoke-UpdateDownload -Uri $uri -Destination $destination -Asset $asset
      if ((Get-GitBlobHash $destination) -ne $entry.sha) { throw "Downloaded file does not match the commit: $asset" }
    }

    # The launcher only trusts update bundles at least as new as the installed build.
    [System.IO.File]::WriteAllText((Join-Path $stageRoot 'bundle-version.txt'), "$commitSha`n$commitTimestamp`n", [System.Text.Encoding]::ASCII)

    if (Test-Path -LiteralPath $bundleRoot) { Remove-Item -LiteralPath $bundleRoot -Recurse -Force }
    Move-Item -LiteralPath $stageRoot -Destination $bundleRoot
    $pointerTemp = Join-Path $UpdateRoot ('active-' + [guid]::NewGuid().ToString('N') + '.tmp')
    [System.IO.File]::WriteAllText($pointerTemp, $commitSha, [System.Text.Encoding]::ASCII)
    Move-Item -LiteralPath $pointerTemp -Destination $ActivePath -Force
    Write-UpdateLog "Activated viewer bundle $commitSha after verifying all $($assets.Count) files in $([int]$UpdateClock.Elapsed.TotalSeconds)s."

    # Keep the new and the previous bundle (a running window may still use it).
    Get-ChildItem -LiteralPath $UpdateRoot -Directory |
      Where-Object { $_.Name -match '^[0-9a-f]{40}$' -and $_.Name -ne $commitSha -and $_.Name -ne $installedCommit } |
      ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  } finally {
    if (Test-Path -LiteralPath $stageRoot) { Remove-Item -LiteralPath $stageRoot -Recurse -Force }
  }
} catch {
  Write-UpdateLog "Update skipped; keeping installed viewer. $($_.Exception.Message)"
  exit 0
} finally {
  if ($HasUpdateMutex) { $UpdateMutex.ReleaseMutex() }
  $UpdateMutex.Dispose()
}

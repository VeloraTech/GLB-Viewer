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
      $file = Get-Item -LiteralPath $Destination
      if ($file.Length -lt 80) { throw "Downloaded asset is unexpectedly small ($($file.Length) bytes)." }
      Write-UpdateLog "Downloaded $Asset ($($file.Length) bytes)."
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
  $assets = @(
    'viewer.html',
    'mcp-server.mjs',
    'mcp-http-server.mjs',
    'sample/ring.glb',
    'src/editor/ViewerShell.js',
    'src/editor/EditorStateStore.js',
    'src/editor/ToolRegistry.js',
    'src/editor/WorkspaceManager.js',
    'src/editor/ViewportInteraction.js',
    'src/editor/SceneRuntime.js',
    'src/editor/CommandPalette.js',
    'src/editor/OrbitPreview.js',
    'src/editor/ViewportWorkspace.js',
    'src/editor/MultiObjectTransform.js',
    'src/editor/MaterialSlots.js',
    'src/editor/ZoomLevel.js',
    'three/examples/jsm/controls/OrbitControls.js',
    'three/examples/jsm/controls/TransformControls.js',
    'three/examples/jsm/environments/RoomEnvironment.js',
    'three/examples/jsm/loaders/RGBELoader.js',
    'three/examples/jsm/loaders/GLTFLoader.js',
    'three/examples/jsm/loaders/OBJLoader.js',
    'three/examples/jsm/loaders/MTLLoader.js',
    'three/examples/jsm/loaders/STLLoader.js',
    'three/examples/jsm/loaders/DRACOLoader.js',
    'three/examples/jsm/loaders/KTX2Loader.js',
    'three/examples/jsm/libs/meshopt_decoder.module.js',
    'three/examples/jsm/libs/meshopt_encoder.module.js',
    'three/examples/jsm/libs/ktx-parse.module.js',
    'three/examples/jsm/libs/zstddec.module.js',
    'three/examples/jsm/utils/WorkerPool.js',
    'three/examples/jsm/math/ColorSpaces.js',
    'three/examples/jsm/libs/draco/gltf/draco_decoder.js',
    'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js',
    'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm',
    'three/examples/jsm/libs/basis/basis_transcoder.js',
    'three/examples/jsm/libs/basis/basis_transcoder.wasm',
    'three/examples/jsm/utils/BufferGeometryUtils.js',
    'three/examples/jsm/exporters/GLTFExporter.js',
    'three/examples/jsm/exporters/OBJExporter.js',
    'three/examples/jsm/exporters/STLExporter.js',
    'src/core/ModelFormatSupport.js',
    'src/core/ResourceDisposer.js',
    'src/core/PerformanceMonitor.js',
    'src/core/RenderLoopLifecycle.js',
    'src/core/WebGLContextLifecycle.js',
    'src/core/HardwareProviders.js',
    'src/core/AdaptiveQualityPolicy.js',
    'src/core/AdaptiveRendererController.js',
    'src/core/SceneStore.js',
    'src/core/CommandHistory.js',
    'src/core/SceneCommands.js',
    'src/core/ModelInspector.js',
    'src/core/AnimationPlayback.js',
    'src/core/EnvironmentManager.js',
    'src/core/GltfValidation.js',
    'src/core/MeshoptCompression.js',
    'src/core/MeshoptCompressionWorker.js'
  )

  $validatorVersion = '2.0.0-dev.3.10'
  $stageRoot = Join-Path $UpdateRoot ('.staging-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
  try {
    foreach ($asset in $assets) {
      $destination = Join-Path $stageRoot $asset
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
      $uri = "https://raw.githubusercontent.com/$Owner/$Repository/$commitSha/$asset"
      Invoke-UpdateDownload -Uri $uri -Destination $destination -Asset $asset
      $content = $null
      if ($asset -notlike '*.glb' -and $asset -notlike '*.wasm') { $content = [System.IO.File]::ReadAllText($destination) }
      if ($asset -eq 'viewer.html' -and ($content -notmatch '<!DOCTYPE html>' -or $content -notmatch 'GLB Viewer')) {
        throw 'Downloaded viewer.html failed its content check.'
      }
      if ($asset.EndsWith('.js') -and $asset -ne 'src/editor/ViewerShell.js' -and $asset -notmatch '^three/examples/jsm/libs/(draco|basis)/' -and $content -notmatch 'export ') {
        throw "Downloaded module failed its content check: $asset"
      }
    }

    # Khronos' official validator is distributed as a compiled JS package.
    # Pin the published version and stage it beside the viewer for offline use.
    $validatorRoot = Join-Path $stageRoot 'gltf-validator'
    New-Item -ItemType Directory -Force -Path $validatorRoot | Out-Null
    foreach ($validatorAsset in @('module.mjs', 'gltf_validator.dart.js', 'LICENSE', 'NOTICES')) {
      $destination = Join-Path $validatorRoot $validatorAsset
      $downloaded = $false
      foreach ($cdn in @('https://cdn.jsdelivr.net/npm', 'https://unpkg.com')) {
        try {
          $uri = "$cdn/gltf-validator@$validatorVersion/$validatorAsset"
          Invoke-UpdateDownload -Uri $uri -Destination $destination -Asset "Khronos Validator $validatorAsset"
          $downloaded = $true
          break
        } catch {
          Write-UpdateLog "Validator CDN failed for $validatorAsset; trying fallback. $($_.Exception.Message)"
        }
      }
      if (-not $downloaded) { throw "Could not download Khronos Validator asset: $validatorAsset" }
      $content = [System.IO.File]::ReadAllText($destination)
      if ($validatorAsset -eq 'module.mjs' -and $content -notmatch 'gltf_validator\.dart\.js') {
        throw 'The Khronos Validator module entry point failed its content check.'
      }
      if ($validatorAsset -eq 'gltf_validator.dart.js' -and (Get-Item -LiteralPath $destination).Length -lt 200000) {
        throw 'The Khronos Validator runtime is unexpectedly small.'
      }
    }

    [System.IO.File]::WriteAllText((Join-Path $validatorRoot 'package.json'), '{"type":"commonjs"}')
    # The launcher only trusts update bundles at least as new as the installed build.
    [System.IO.File]::WriteAllText((Join-Path $stageRoot 'bundle-version.txt'), "$commitSha`n$commitTimestamp`n", [System.Text.Encoding]::ASCII)

    if (Test-Path -LiteralPath $bundleRoot) { Remove-Item -LiteralPath $bundleRoot -Recurse -Force }
    Move-Item -LiteralPath $stageRoot -Destination $bundleRoot
    $pointerTemp = Join-Path $UpdateRoot ('active-' + [guid]::NewGuid().ToString('N') + '.tmp')
    [System.IO.File]::WriteAllText($pointerTemp, $commitSha, [System.Text.Encoding]::ASCII)
    Move-Item -LiteralPath $pointerTemp -Destination $ActivePath -Force
    Write-UpdateLog "Activated viewer bundle $commitSha after downloading all $($assets.Count) assets in $([int]$UpdateClock.Elapsed.TotalSeconds)s."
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

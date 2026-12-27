<#
.SYNOPSIS
    Builds the Zerohold production linux/amd64 container image locally and exports a
    SHA-256 attested archive ready for zero-build `docker load` deployment on the 4 GB VPS.

.DESCRIPTION
    CRITICAL DEPLOYMENT INVARIANT:
    The target production VPS has ~4 GB RAM shared across multiple live workloads.
    NEVER run `docker build`, `docker compose build`, `npm ci`, `pnpm build`, or `next build`
    on the remote VPS. Always build `linux/amd64` locally with this script, upload the
    tarball + `.sha256` file via `scp`, and run `docker/deploy-vps-load.sh` on the VPS.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$SiteUrl = "https://zeroholdpay.com",

    [Parameter(Mandatory = $false)]
    [string]$DashboardUrl = "https://zeroholdpay.com",

    [Parameter(Mandatory = $false)]
    [string]$CheckoutUrl = "https://checkout.zeroholdpay.com",

    [Parameter(Mandatory = $false)]
    [string]$ApiUrl = "https://api.zeroholdpay.com",

    [Parameter(Mandatory = $false)]
    [string]$ImageTag = "zerohold-monorepo:prod",

    [Parameter(Mandatory = $false)]
    [string]$OutputDir = "dist-images",

    [Parameter(Mandatory = $false)]
    [switch]$Compress,

    [Parameter(Mandatory = $false)]
    [switch]$SkipSave
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker CLI is not installed or not in PATH."
}

Push-Location $RepoRoot
try {
    Write-Host "==> [Zerohold Release] Building local linux/amd64 image '$ImageTag' from $RepoRoot ..." -ForegroundColor Cyan
    Write-Host "    NEXT_PUBLIC_SITE_URL      = $SiteUrl"
    Write-Host "    NEXT_PUBLIC_DASHBOARD_URL = $DashboardUrl"
    Write-Host "    NEXT_PUBLIC_CHECKOUT_URL  = $CheckoutUrl"
    Write-Host "    NEXT_PUBLIC_API_URL       = $ApiUrl"

    $buildxArgs = @(
        "buildx",
        "build",
        "--platform", "linux/amd64",
        "-f", "docker/Dockerfile",
        "-t", $ImageTag,
        "--build-arg", "NEXT_PUBLIC_SITE_URL=$SiteUrl",
        "--build-arg", "NEXT_PUBLIC_DASHBOARD_URL=$DashboardUrl",
        "--build-arg", "NEXT_PUBLIC_CHECKOUT_URL=$CheckoutUrl",
        "--build-arg", "NEXT_PUBLIC_API_URL=$ApiUrl",
        "--load",
        "."
    )

    & docker @buildxArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Local linux/amd64 Docker build failed with exit code $LASTEXITCODE."
    }

    $inspectedPlatform = (& docker image inspect $ImageTag --format "{{.Os}}/{{.Architecture}}").Trim()
    if ($LASTEXITCODE -ne 0) {
        throw "Unable to inspect built image '$ImageTag'."
    }
    if ($inspectedPlatform -ne "linux/amd64") {
        throw "Architecture mismatch: expected 'linux/amd64', got '$inspectedPlatform'."
    }
    Write-Host "==> Verified local image platform: $inspectedPlatform" -ForegroundColor Green

    if ($SkipSave) {
        Write-Host "==> -SkipSave specified; skipping tarball export." -ForegroundColor Yellow
        return
    }

    if ([System.IO.Path]::IsPathRooted($OutputDir)) {
        $ResolvedOutputDir = $OutputDir
    } else {
        $ResolvedOutputDir = Join-Path $RepoRoot $OutputDir
    }

    if (-not (Test-Path -LiteralPath $ResolvedOutputDir)) {
        New-Item -ItemType Directory -Path $ResolvedOutputDir -Force | Out-Null
    }

    $TarFileName = "zerohold-monorepo-prod-amd64.tar"
    $TarPath = Join-Path $ResolvedOutputDir $TarFileName

    if (Test-Path -LiteralPath $TarPath) {
        Remove-Item -LiteralPath $TarPath -Force
    }

    Write-Host "==> Exporting image '$ImageTag' to '$TarPath' ..." -ForegroundColor Cyan
    & docker save -o $TarPath $ImageTag
    if ($LASTEXITCODE -ne 0) {
        throw "docker save failed with exit code $LASTEXITCODE."
    }

    $FinalArchivePath = $TarPath
    $FinalArchiveName = $TarFileName

    if ($Compress) {
        $GzFileName = "$TarFileName.gz"
        $GzPath = Join-Path $ResolvedOutputDir $GzFileName
        if (Test-Path -LiteralPath $GzPath) {
            Remove-Item -LiteralPath $GzPath -Force
        }

        Write-Host "==> Compressing archive to '$GzPath' ..." -ForegroundColor Cyan
        $inStream = [System.IO.File]::OpenRead($TarPath)
        try {
            $outStream = [System.IO.File]::Create($GzPath)
            try {
                $gzipStream = New-Object System.IO.Compression.GZipStream(
                    $outStream,
                    [System.IO.Compression.CompressionLevel]::Optimal
                )
                try {
                    $inStream.CopyTo($gzipStream)
                } finally {
                    $gzipStream.Dispose()
                }
            } finally {
                $outStream.Dispose()
            }
        } finally {
            $inStream.Dispose()
        }

        Remove-Item -LiteralPath $TarPath -Force
        $FinalArchivePath = $GzPath
        $FinalArchiveName = $GzFileName
    }

    $HashRecord = Get-FileHash -LiteralPath $FinalArchivePath -Algorithm SHA256
    $HashHex = $HashRecord.Hash.ToLowerInvariant()
    $ShaPath = "$FinalArchivePath.sha256"

    # Write BOM-free UTF-8 with Unix LF so `sha256sum -c` succeeds cleanly on Linux VPS
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($ShaPath, "$HashHex  $FinalArchiveName`n", $Utf8NoBom)

    $SizeMb = [Math]::Round(((Get-Item -LiteralPath $FinalArchivePath).Length / 1MB), 2)
    Write-Host "==> Artifact ready: $FinalArchivePath ($SizeMb MB)" -ForegroundColor Green
    Write-Host "==> SHA-256:        $HashHex ($ShaPath)" -ForegroundColor Green
    Write-Host ""
    Write-Host "Next steps (Zero-Build 4 GB VPS Deployment):" -ForegroundColor Cyan
    Write-Host "  1. scp `"$FinalArchivePath`" `"$ShaPath`" user@vps:/opt/zerohold/dist-images/"
    Write-Host "  2. ssh user@vps `"cd /opt/zerohold && sh ./docker/deploy-vps-load.sh`""
} finally {
    Pop-Location
}

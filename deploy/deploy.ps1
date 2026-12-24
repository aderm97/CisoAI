<#
.SYNOPSIS
  Provision, configure and deploy CisoAI to a Hostinger KVM VPS from this PC.

.DESCRIPTION
  Actions (run in this order the first time):
    Provision    as root: Docker, firewall, fail2ban, swap, deploy user, SSH hardening
    InitEnv      create /opt/cisoai/.env on the server: fresh DB password and
                 AUTH_SECRET, AI keys copied from this folder's .env (values are
                 never printed)
    Deploy       package this folder, upload it, build images on the server,
                 migrate the database, restart (default action)
    CreateAdmin  interactive: create the first admin login (run it yourself)
    Status       container status + health check
    Logs         last 200 log lines of the app containers

.EXAMPLE
  .\deploy\deploy.ps1 -Server 203.0.113.10 -Action Provision
  .\deploy\deploy.ps1 -Server 203.0.113.10 -Action InitEnv -Domain app.example.com
  .\deploy\deploy.ps1 -Server 203.0.113.10
  .\deploy\deploy.ps1 -Server 203.0.113.10 -Action CreateAdmin
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Server,
    [ValidateSet('Deploy', 'Provision', 'InitEnv', 'CreateAdmin', 'Status', 'Logs')]
    [string]$Action = 'Deploy',
    [string]$Domain,
    [string]$User = 'cisoai',
    [string]$KeyPath = (Join-Path $env:USERPROFILE '.ssh\cisoai_hostinger')
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Remote = '/opt/cisoai'
$Compose = "docker compose -p cisoai -f $Remote/app/deploy/docker-compose.prod.yml --env-file $Remote/.env"
$SshOpts = @('-i', $KeyPath, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=30')

if (-not (Test-Path -LiteralPath $KeyPath)) {
    throw "SSH key not found at $KeyPath. Create it with: ssh-keygen -t ed25519 -f `"$KeyPath`" -C cisoai-deploy"
}

function Invoke-Remote {
    param([string]$Login, [string]$Command, [switch]$Tty)
    # Keep $Command free of double quotes: Windows PowerShell 5.1 mangles them for native exes.
    $sshArgs = @($SshOpts)
    if ($Tty) { $sshArgs += '-t' }
    $sshArgs += @("$Login@$Server", $Command)
    & ssh.exe @sshArgs
    if ($LASTEXITCODE -ne 0) { throw "Remote command failed (exit $LASTEXITCODE)." }
}

function Send-File {
    param([string]$Local, [string]$Login, [string]$Dest)
    & scp.exe @SshOpts -q $Local "$Login@${Server}:$Dest"
    if ($LASTEXITCODE -ne 0) { throw "Upload failed: $Local" }
}

function New-HexSecret([int]$Bytes) {
    $buf = New-Object byte[] $Bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
    -join ($buf | ForEach-Object { $_.ToString('x2') })
}

function Read-DotEnv([string]$Path) {
    $map = @{}
    if (-not (Test-Path -LiteralPath $Path)) { return $map }
    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
            $val = $Matches[2]
            if ($val.Length -ge 2 -and (($val[0] -eq '"' -and $val[-1] -eq '"') -or ($val[0] -eq "'" -and $val[-1] -eq "'"))) {
                $val = $val.Substring(1, $val.Length - 2)
            }
            $map[$Matches[1]] = $val
        }
    }
    return $map
}

switch ($Action) {

    'Provision' {
        Write-Host "==> Provisioning $Server as root" -ForegroundColor Cyan
        Send-File (Join-Path $PSScriptRoot 'provision.sh') 'root' '/root/cisoai-provision.sh'
        Invoke-Remote 'root' ('sed -i ''s/\r$//'' /root/cisoai-provision.sh && DEPLOY_USER={0} bash /root/cisoai-provision.sh' -f $User)
        Write-Host "`nCheck the deploy user works:  ssh -i `"$KeyPath`" $User@$Server" -ForegroundColor Green
    }

    'InitEnv' {
        if (-not $Domain) { throw '-Domain is required for InitEnv (e.g. -Domain app.example.com).' }
        & ssh.exe @SshOpts "$User@$Server" "test -f $Remote/.env"
        if ($LASTEXITCODE -eq 255) { throw "Could not connect to $User@$Server over SSH." }
        if ($LASTEXITCODE -eq 0) {
            throw "$Remote/.env already exists on the server. Edit it there (nano $Remote/.env); regenerating would change the database password."
        }

        $local = Read-DotEnv (Join-Path $ProjectRoot '.env')
        $lines = @(
            "DOMAIN=$Domain",
            'POSTGRES_USER=tygr',
            'POSTGRES_DB=tygr',
            "POSTGRES_PASSWORD=$(New-HexSecret 24)",
            "AUTH_SECRET=$(New-HexSecret 32)",
            'AUTH_MODE=production',
            'DEMO_PASSWORD='
        )
        $copied = @(); $empty = @()
        foreach ($k in 'ANTHROPIC_API_KEY', 'PINECONE_API_KEY', 'KIMI_API_KEY', 'KIMI_BASE_URL', 'KIMI_MODEL',
                       'CEREBRAS_API_KEY', 'CEREBRAS_MODEL', 'GEMINI_API_KEY', 'OPENAI_API_KEY') {
            $v = ''
            if ($local.ContainsKey($k)) { $v = $local[$k] }
            if ($v) { $copied += $k } else { $empty += $k }
            $lines += "$k=$v"
        }

        $tmp = Join-Path $env:TEMP ("cisoai-env-{0}.tmp" -f [guid]::NewGuid())
        try {
            [System.IO.File]::WriteAllText($tmp, (($lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding $false))
            Send-File $tmp $User "$Remote/.env.upload"
            Invoke-Remote $User "install -m 600 $Remote/.env.upload $Remote/.env && rm -f $Remote/.env.upload"
        }
        finally {
            Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        }
        Write-Host "==> Wrote $Remote/.env (mode 600) for https://$Domain" -ForegroundColor Green
        Write-Host "    Generated: POSTGRES_PASSWORD, AUTH_SECRET"
        Write-Host "    Copied from local .env: $($copied -join ', ')"
        if ($empty) { Write-Host "    Left empty: $($empty -join ', ')" -ForegroundColor Yellow }
    }

    'Deploy' {
        # The API and UI cannot build without these; fail here instead of on the server.
        $required = @(
            'Dockerfile', 'Dockerfile.shell', 'package.json', 'package-lock.json', 'tsconfig.json', 'prisma/schema.prisma',
            'src/api/server.ts', 'src/api/routes/index.ts', 'src/api/routes/_shared.ts',
            'src/api/middleware/auth.ts', 'src/api/middleware/security-headers.ts', 'src/api/middleware/request-id.ts',
            'src/worker/worker.ts', 'cisoai-ui/package.json', 'cisoai-ui/Dockerfile'
        )
        $missing = @($required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $ProjectRoot $_)) })
        $nextAuthDir = Join-Path $ProjectRoot 'cisoai-ui\app\api\auth\[...nextauth]'
        if (-not (Get-ChildItem -LiteralPath $nextAuthDir -File -ErrorAction SilentlyContinue)) {
            $missing += 'cisoai-ui/app/api/auth/[...nextauth]/route.ts'
        }
        if ($missing.Count -gt 0) {
            throw ("This copy of the project is incomplete; refusing to deploy. Missing:`n  " + ($missing -join "`n  "))
        }

        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $tarName = "cisoai-$stamp.tar.gz"
        $tarPath = Join-Path $env:TEMP $tarName
        $excludes = @('node_modules', '.git', '.next', 'dist', '.env', '.env.*', '*.log', '*.tsbuildinfo',
                      'legacy', 'crates', 'coverage', '.vscode', '.claude', 'tygr_landing')
        $tarArgs = @('-czf', $tarPath) + @($excludes | ForEach-Object { "--exclude=$_" }) + @('-C', $ProjectRoot, '.')

        try {
            Write-Host "==> Packaging $ProjectRoot" -ForegroundColor Cyan
            & "$env:WINDIR\System32\tar.exe" @tarArgs
            if ($LASTEXITCODE -ne 0) { throw 'tar failed.' }
            Write-Host ("    {0} ({1:N1} MB)" -f $tarName, ((Get-Item -LiteralPath $tarPath).Length / 1MB))

            Write-Host "==> Uploading to $Server" -ForegroundColor Cyan
            Send-File $tarPath $User "$Remote/incoming/$tarName"
            Send-File (Join-Path $PSScriptRoot 'remote-deploy.sh') $User "$Remote/incoming/remote-deploy.sh"

            Write-Host '==> Building and starting on the server (first build takes a while)' -ForegroundColor Cyan
            Invoke-Remote $User ('sed -i ''s/\r$//'' {0}/incoming/remote-deploy.sh && bash {0}/incoming/remote-deploy.sh {0}/incoming/{1}' -f $Remote, $tarName)
        }
        finally {
            Remove-Item -LiteralPath $tarPath -Force -ErrorAction SilentlyContinue
        }
    }

    'CreateAdmin' {
        Invoke-Remote $User "$Compose run --rm --no-deps api node deploy/create-admin.mjs" -Tty
    }

    'Status' {
        Invoke-Remote $User ("$Compose ps && D=`$(grep -E '^DOMAIN=' $Remote/.env | cut -d= -f2-) && curl -s -o /dev/null -w '%{url_effective} -> HTTP %{http_code}\n' --max-time 20 https://`$D/api/health")
    }

    'Logs' {
        Invoke-Remote $User "$Compose logs --tail 200 api worker ui caddy"
    }
}

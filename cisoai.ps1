# CisoAI Launcher for PowerShell
# Add this to your PowerShell profile for quick access

param(
    [string]$Target,
    [string]$Type = "web-app-pentest",
    [switch]$Help,
    [switch]$Version
)

$CisoAIPath = Split-Path -Parent $MyInvocation.MyCommand.Path
$TsxPath = "npx"

if ($Help) {
    & $TsxPath tsx "$CisoAIPath\cisoai.ts" --help
    exit
}

if ($Version) {
    & $TsxPath tsx "$CisoAIPath\cisoai.ts" --version
    exit
}

$args = @()
if ($Target) {
    $args += "--target", $Target
}
if ($Type -ne "web-app-pentest") {
    $args += "--type", $Type
}

& $TsxPath tsx "$CisoAIPath\cisoai.ts" @args

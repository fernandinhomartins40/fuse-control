# Instala o Fuse Remoto neste computador: liga o PC ao painel (tela "Computador"), começa com o Windows
# e reinicia sozinho se cair. Uso: botão direito > Executar com o PowerShell (ou "Instalar Fuse Remoto.cmd").
param([string]$Chave = '')
$ErrorActionPreference = 'Stop'
$home_ = Join-Path $env:APPDATA 'FuseRemoto'
New-Item -ItemType Directory -Force $home_ | Out-Null
Write-Host 'Fuse Remoto: instalando...' -ForegroundColor Cyan

# 1. Python
$py = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $py) {
  Write-Host 'Instalando o Python (uma vez só)...'
  winget install -e --id Python.Python.3.13 --scope user --accept-package-agreements --accept-source-agreements | Out-Null
  $py = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\pythonw.exe'
}
$pyexe = Join-Path (Split-Path $py) 'python.exe'
& $pyexe -m pip install --user -q --disable-pip-version-check mss pillow pynput

# 2. Programa e chave fixa
Copy-Item (Join-Path $PSScriptRoot 'fuse-remoto.py') (Join-Path $home_ 'fuse-remoto.py') -Force
$tokenFile = Join-Path $home_ 'token'
if ($Chave) { Set-Content -Path $tokenFile -Value $Chave.Trim() -NoNewline -Encoding ascii }
if (-not (Test-Path $tokenFile)) {
  $Chave = Read-Host 'Cole a chave do Fuse Remoto (está nos segredos do painel: REMOTE_TOKEN)'
  Set-Content -Path $tokenFile -Value $Chave.Trim() -NoNewline -Encoding ascii
}
# Só o usuário lê a chave.
icacls $tokenFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

# As contas do Claude Code guardadas (login de cada uma) também só o usuário lê.
$contas = Join-Path $home_ 'contas'
New-Item -ItemType Directory -Force $contas | Out-Null
icacls $contas /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null

# Plugin do VS Code: abas e plugins em botões no celular
$code = (Get-Command code.cmd -ErrorAction SilentlyContinue).Source
if ($code) {
  $vsix = Join-Path $home_ 'fuse-remoto.vsix'
  & $pyexe (Join-Path $PSScriptRoot 'vscode\empacotar.py') $vsix
  & $code --install-extension $vsix --force
}

# 3. Começa com o Windows e volta sozinho se cair
$action = New-ScheduledTaskAction -Execute $py -Argument ('"' + (Join-Path $home_ 'fuse-remoto.py') + '"')
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Fuse Remoto' -Action $action -Trigger $trigger -Settings $settings -Description 'Liga este computador ao painel Fuse Control' -Force | Out-Null

# 4. Não dormir na tomada (senão o painel perde o computador)
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Stop-ScheduledTask -TaskName 'Fuse Remoto' -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName 'Fuse Remoto'

# 5. Tela "VS Code" do painel
& (Join-Path $PSScriptRoot 'pc\instalar.ps1')
Write-Host 'Pronto! Abra https://painel.fuseagencia.com.br/remoto no celular.' -ForegroundColor Green

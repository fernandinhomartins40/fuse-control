# Instala neste computador o programa da tela "VS Code" do painel. Usa a chave que o Fuse Remoto já guardou,
# começa com o Windows e volta sozinho se cair. Não mexe no Fuse Remoto nem nas janelas abertas.
$ErrorActionPreference = 'Stop'
$casa = Join-Path $env:APPDATA 'FuseRemoto'
if (-not (Test-Path (Join-Path $casa 'token'))) { throw 'Instale primeiro o Fuse Remoto (Instalar Fuse Remoto.cmd).' }
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements | Out-Null
  $node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
}
$destino = Join-Path $casa 'pc'
New-Item -ItemType Directory -Force $destino | Out-Null
Copy-Item (Join-Path $PSScriptRoot '*.js') $destino -Force
# O login de cada conta do Claude e do Codex: só o usuário lê.
foreach ($logins in (Join-Path $casa 'logins'), (Join-Path $casa 'logins-codex')) {
  New-Item -ItemType Directory -Force $logins | Out-Null
  icacls $logins /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null
}

$nome = 'Fuse VS Code'
# conhost --headless: roda sem abrir janela preta.
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument ('--headless "' + $node + '" "' + (Join-Path $destino 'agente.js') + '"') -WorkingDirectory $destino
$login = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$sempre = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Stop-ScheduledTask -TaskName $nome -ErrorAction SilentlyContinue
# Parar a tarefa fecha só o conhost: o programa antigo precisa sair para o novo entrar.
$antigo = Join-Path $destino 'agente.js'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($antigo) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 2
Register-ScheduledTask -TaskName $nome -Action $action -Trigger $login, $sempre -Settings $settings -Description 'Liga este computador à tela VS Code do painel Fuse Control' -Force | Out-Null
Start-ScheduledTask -TaskName $nome
Write-Host 'Pronto! Abra https://painel.fuseagencia.com.br/vscode no celular.' -ForegroundColor Green

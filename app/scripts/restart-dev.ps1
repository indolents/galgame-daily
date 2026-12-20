param([string]$ProbePost='',[switch]$ConnectAccount,[switch]$ApiOnly,[string]$RetryJob='')
$ErrorActionPreference='Stop'
$restartRoot=Split-Path -Parent $PSScriptRoot
$statusPath=Join-Path $restartRoot '.runtime/live-status.json'
if(Test-Path -LiteralPath $statusPath){
  $lastStatus=Get-Content -Raw -Encoding UTF8 -LiteralPath $statusPath | ConvertFrom-Json
  if(@($lastStatus.jobs | Where-Object {$_.status -in @('running','queued')}).Count -gt 0){throw 'Pause active tasks before restarting the application.'}
}
$expectedExe=[System.IO.Path]::GetFullPath((Join-Path $restartRoot 'node_modules/electron/dist/electron.exe'))
$runningMain=Get-CimInstance Win32_Process | Where-Object {$_.ExecutablePath -eq $expectedExe -and $_.CommandLine -notmatch '--type='}
foreach($mainProcess in $runningMain){Stop-Process -Id $mainProcess.ProcessId}
$restartArgs=@("`"$restartRoot`"", "--diagnostic-file=$statusPath")
if($ProbePost){$restartArgs+=@("--probe-post=$ProbePost","--probe-output=$(Join-Path $restartRoot '.runtime/tieba-probe.json')")}
if($ConnectAccount){$restartArgs+='--connect-account'}
if($ApiOnly){$restartArgs+='--probe-api-only'}
if($RetryJob){$restartArgs+="--retry-job=$RetryJob"}
$newMain=Start-Process -FilePath $expectedExe -ArgumentList $restartArgs -WorkingDirectory $restartRoot -WindowStyle Hidden -PassThru
$newMain.Id

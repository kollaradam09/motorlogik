# Adds or removes one folder in the current user's PATH. Used by the Motronic AI installer and uninstaller.
# Keeps the value as REG_EXPAND_SZ and never expands other entries (%USERPROFILE% stays as written).
param([Parameter(Mandatory)][ValidateSet('add','remove')][string]$Action, [Parameter(Mandatory)][string]$Folder)
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$Folder = $Folder.Trim().Trim('"').TrimEnd('\')
$norm = { param($p) $p.Trim().Trim('"').TrimEnd('\').ToLowerInvariant() }
$target = & $norm $Folder
$parts = @($old -split ';' | Where-Object { $_.Trim() -ne '' -and (& $norm $_) -ne $target })
if ($Action -eq 'add') { $parts += $Folder }
$new = $parts -join ';'
if ($new -ne $old) {
  if ($new) { $key.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]::ExpandString) } else { $key.DeleteValue('Path', $false) }
  # Tell running programs (Explorer) that the environment changed, so new terminals see it.
  [Environment]::SetEnvironmentVariable('MOTRONICAI_PATH_REFRESH', '1', 'User')
  [Environment]::SetEnvironmentVariable('MOTRONICAI_PATH_REFRESH', $null, 'User')
}
$key.Close()

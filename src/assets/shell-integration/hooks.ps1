# exDEXex shell integration for PowerShell: marks prompts, commands and exit codes (OSC 133)
# and reports the working directory (OSC 7). Runs after the user's profile.
if (-not $Global:__ExdexexInstalled -and -not $env:VSCODE_SHELL_INTEGRATION) {
    $Global:__ExdexexInstalled = $true
    $Global:__ExdexexPrompt = $function:prompt
    $Global:__ExdexexLastId = (Get-History -Count 1).Id
    function Global:prompt {
        $ok = $?
        $code = if ($ok) { 0 } elseif ($Global:LASTEXITCODE) { $Global:LASTEXITCODE } else { 1 }
        $last = Get-History -Count 1
        $esc = [char]27; $bel = [char]7
        $out = ''
        if ($last -and $last.Id -ne $Global:__ExdexexLastId) {
            $out += "$esc]133;D;$code$bel"
            $Global:__ExdexexLastId = $last.Id
        }
        if ($PWD.Provider.Name -eq 'FileSystem') {
            $path = ($PWD.ProviderPath -replace '\\', '/')
            if (-not $path.StartsWith('/')) { $path = "/$path" }
            $path = [Uri]::EscapeDataString($path) -replace '%2F', '/' -replace '%3A', ':'
            $out += "$esc]7;file://$([Environment]::MachineName)$path$bel"
        }
        $out + "$esc]133;A$bel" + (& $Global:__ExdexexPrompt) + "$esc]133;B$bel"
    }
    if (Get-Module -Name PSReadLine) {
        $Global:__ExdexexReadLine = $function:PSConsoleHostReadLine
        function Global:PSConsoleHostReadLine {
            $line = & $Global:__ExdexexReadLine
            if ($line) {
                $text = ($line -replace '\\', '\\' -replace ';', '\x3b' -replace "`r?`n", '\x0a' -replace '[\x00-\x1f\x7f]', ' ')
                [Console]::Write("$([char]27)]633;E;$text$([char]7)$([char]27)]133;C$([char]7)")
            }
            $line
        }
    }
}

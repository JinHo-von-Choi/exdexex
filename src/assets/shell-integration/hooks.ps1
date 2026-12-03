# exDEXex shell integration for PowerShell: marks prompts, commands and exit codes (OSC 133)
# and reports the working directory (OSC 7). Runs after the user's profile.
if (-not $Global:__ExdexexInstalled -and -not $env:VSCODE_SHELL_INTEGRATION) {
    $Global:__ExdexexInstalled = $true
    $Global:__ExdexexPrompt = $function:prompt
    $Global:__ExdexexLastId = (Get-History -Count 1).Id
    function Global:__ExdexexEscape($text) {
        $text -replace '\\', '\\' -replace ';', '\x3b' -replace "`r?`n", '\x0a' -replace '[\x00-\x1f\x7f]', ' '
    }
    function Global:prompt {
        $ok = $?
        $code = if ($ok) { 0 } elseif ($Global:LASTEXITCODE) { $Global:LASTEXITCODE } else { 1 }
        $last = Get-History -Count 1
        $esc = [char]27; $bel = [char]7
        $out = ''
        if ($last -and $last.Id -ne $Global:__ExdexexLastId) {
            if (Get-Command -Name __ExdexexReadLine -ErrorAction Ignore) {
                $out += "$esc]133;D;$code$bel"
            } else {
                # Without PSReadLine (PowerShell turns it off for screen readers) the command
                # is only known now that it has ended
                $text = __ExdexexEscape $last.CommandLine
                $ms = [int]($last.EndExecutionTime - $last.StartExecutionTime).TotalMilliseconds
                $out += "$esc]633;E;$text$bel$esc]133;C$bel$esc]133;D;$code;ms=$ms$bel"
            }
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
        Set-Item -Path function:Global:__ExdexexReadLine -Value $function:PSConsoleHostReadLine
        function Global:PSConsoleHostReadLine {
            $line = __ExdexexReadLine
            if ($line) {
                $text = __ExdexexEscape $line
                [Console]::Write("$([char]27)]633;E;$text$([char]7)$([char]27)]133;C$([char]7)")
            }
            $line
        }
    }
}

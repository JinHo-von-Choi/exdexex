# exDEXex shell integration for zsh: marks prompts, commands and exit codes (OSC 133) and
# reports the working directory (OSC 7). Loaded at the end of the startup files.
if [[ -o interactive && -z $__exdexex_zsh && -z $VSCODE_SHELL_INTEGRATION && -z $ITERM_SHELL_INTEGRATION_INSTALLED ]]; then
    typeset -g __exdexex_zsh=1 __exdexex_ran=0

    __exdexex_preexec() {
        local cmd=$1
        cmd=${cmd//\\/\\\\}
        cmd=${cmd//;/\\x3b}
        cmd=${cmd//$'\n'/\\x0a}
        cmd=${cmd//[[:cntrl:]]/ }
        printf '\e]633;E;%s\a\e]133;C\a' "${cmd[1,4000]}"
        __exdexex_ran=1
    }

    __exdexex_urlpath() {
        emulate -L zsh
        setopt localoptions no_multibyte
        local LC_ALL=C s=$PWD c out i
        for (( i = 1; i <= ${#s}; i++ )); do
            c=$s[i]
            if [[ $c == [a-zA-Z0-9/._~-] ]]; then out+=$c; else out+=%$(printf '%02X' "'$c"); fi
        done
        print -rn -- $out
    }

    __exdexex_precmd() {
        local exit_status=$?
        if (( __exdexex_ran )); then
            printf '\e]133;D;%s\a' $exit_status
            __exdexex_ran=0
        fi
        printf '\e]7;file://%s%s\a' "$HOST" "$(__exdexex_urlpath)"
        # Prompt themes may set PS1 again for every prompt
        if [[ $PS1 != *'133;A'* ]]; then
            PS1=$'%{\e]133;A\a%}'$PS1$'%{\e]133;B\a%}'
        fi
    }

    autoload -Uz add-zsh-hook
    add-zsh-hook preexec __exdexex_preexec
    add-zsh-hook precmd __exdexex_precmd
fi

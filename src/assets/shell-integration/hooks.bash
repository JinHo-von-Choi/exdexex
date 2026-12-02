# exDEXex shell integration for bash 4.4 and later: marks prompts, commands and exit codes
# (OSC 133) and reports the working directory (OSC 7). Loaded at the end of the startup files.
if [[ $- == *i* && -z $__exdexex_bash && -z $VSCODE_SHELL_INTEGRATION && -z $ITERM_SHELL_INTEGRATION_INSTALLED ]] \
    && (( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )); then
    __exdexex_bash=1
    __exdexex_ran=0
    __exdexex_last=

    # Number of the newest history entry
    __exdexex_histnum() {
        local line
        line=$(HISTTIMEFORMAT= builtin history 1)
        read -r line _ <<< "$line"
        printf '%s' "${line%\*}"
    }

    # Runs in a subshell of PS0, just before a command starts. A command that is not in the
    # history (a leading space, for example) is left for the terminal to read from the screen.
    __exdexex_preexec() {
        local num cmd
        num=$(__exdexex_histnum)
        if [[ -n $num && $num != "$__exdexex_last" ]]; then
            cmd=$(HISTTIMEFORMAT= builtin history 1)
            cmd=${cmd#*[0-9]}
            while [[ $cmd == [0-9*]* ]]; do cmd=${cmd#?}; done
            cmd=${cmd#"${cmd%%[![:space:]]*}"}
            cmd=${cmd//\\/\\\\}
            cmd=${cmd//;/\\x3b}
            cmd=${cmd//$'\n'/\\x0a}
            cmd=${cmd//[[:cntrl:]]/ }
            printf '\e]633;E;%s\a' "${cmd:0:4000}"
        fi
        printf '\e]133;C\a'
    }

    __exdexex_urlpath() {
        local LC_ALL=C s=$PWD i c
        for (( i = 0; i < ${#s}; i++ )); do
            c=${s:i:1}
            case $c in
                [a-zA-Z0-9/._~-]) printf '%s' "$c" ;;
                *) printf '%%%02X' "'$c" ;;
            esac
        done
    }

    __exdexex_restore() { return "$1"; }

    __exdexex_precmd() {
        local status=$? pc
        if (( __exdexex_ran )); then
            printf '\e]133;D;%s\a' "$status"
            __exdexex_ran=0
        fi
        for pc in "${__exdexex_prompt_command[@]}"; do
            __exdexex_restore "$status"
            eval "$pc"
        done
        __exdexex_last=$(__exdexex_histnum)
        printf '\e]7;file://%s%s\a' "${HOSTNAME:-}" "$(__exdexex_urlpath)"
        # Prompt themes may set PS1 again for every prompt
        if [[ $PS1 != *'133;A'* ]]; then
            PS1='\[\e]133;A\a\]'$PS1'\[\e]133;B\a\]'
        fi
        return "$status"
    }

    __exdexex_prompt_command=()
    for __exdexex_pc in "${PROMPT_COMMAND[@]}"; do
        [[ -n $__exdexex_pc ]] && __exdexex_prompt_command+=("$__exdexex_pc")
    done
    unset __exdexex_pc PROMPT_COMMAND
    PROMPT_COMMAND=__exdexex_precmd
    # The arithmetic part sets the flag in this shell; the rest runs in a subshell
    PS0='${__exdexex_last:$((__exdexex_ran=1,0)):0}$(__exdexex_preexec)'$PS0
fi

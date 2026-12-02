# exDEXex shell integration for fish: marks prompts, commands and exit codes (OSC 133) and
# reports the working directory (OSC 7). fish 4 does this by itself.
if set -q EXDEXEX_XDG_DATA_DIRS
    if test -n "$EXDEXEX_XDG_DATA_DIRS"
        set -gx XDG_DATA_DIRS $EXDEXEX_XDG_DATA_DIRS
    else
        set -e XDG_DATA_DIRS
    end
    set -e EXDEXEX_XDG_DATA_DIRS
end
if status is-interactive; and not set -q __exdexex_fish; and not set -q VSCODE_SHELL_INTEGRATION; and string match -qr '^[0-3]\.' -- $version
    set -g __exdexex_fish 1

    function __exdexex_escape
        string join '\\x0a' -- (string replace -a '\\' '\\\\' -- $argv[1] | string replace -a ';' '\\x3b' | string replace -ar '[[:cntrl:]]' ' ')
    end

    function __exdexex_prompt --on-event fish_prompt
        # The user's fish_prompt is defined by now; the end of the prompt is marked after it
        if not functions -q __exdexex_user_prompt
            functions -c fish_prompt __exdexex_user_prompt
            function fish_prompt
                __exdexex_user_prompt
                printf '\e]133;B\a'
            end
        end
        printf '\e]7;file://%s%s\a' (hostname) (string escape --style=url -- $PWD)
        printf '\e]133;A\a'
    end

    function __exdexex_preexec --on-event fish_preexec
        printf '\e]633;E;%s\a\e]133;C\a' (__exdexex_escape "$argv[1]")
    end

    function __exdexex_postexec --on-event fish_postexec
        printf '\e]133;D;%s\a' $status
    end
end

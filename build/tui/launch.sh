#!/bin/sh
# Called by the login hooks of bash/sh, zsh and fish on interactive login shells.
# Starts exdexex-tui for SSH logins when autostart is on, and always gives the
# terminal back in the state it had before.
# Exit status 42: the shell inside the interface ended, so the login session should end.
# Any other status: continue the login shell.

[ -t 0 ] && [ -t 1 ] && [ -t 2 ] || exit 0
[ -n "$SSH_CONNECTION" ] && [ -n "$SSH_TTY" ] || exit 0
[ -z "$SSH_ORIGINAL_COMMAND" ] || exit 0
[ -z "$TMUX$STY$ZELLIJ$EXDEXEX_TUI_ACTIVE" ] || exit 0
case "$TERM" in ""|dumb|unknown) exit 0 ;; esac
[ -z "$VSCODE_IPC_HOOK_CLI" ] && [ "$TERM_PROGRAM" != vscode ] || exit 0
# EXDEXEX_TUI=0 skips it; exDEXex sends LC_EXDEXEX_TUI=0 (SSH servers pass LC_* variables)
[ "$EXDEXEX_TUI" != 0 ] && [ "$LC_EXDEXEX_TUI" != 0 ] || exit 0

here=$(dirname "$(readlink -f "$0")")
tui="$here/exdexex-tui"
[ -x "$tui" ] || exit 0

conf="${XDG_CONFIG_HOME:-$HOME/.config}"
case "$conf" in /*) ;; *) conf="$HOME/.config" ;; esac
conf="$conf/exDEXex"

# Prints the English or the Korean message to stderr, following the "language" setting in
# tui.json, or the locale when it is "auto". Korean needs a UTF-8 locale and no text console.
say() {
    locale="${LC_ALL:-${LC_MESSAGES:-$LANG}}"
    lang=$(sed -n 's/.*"language"[[:space:]]*:[[:space:]]*"\([a-z]*\)".*/\1/p' "$conf/tui.json" 2>/dev/null | head -n 1)
    case "$lang" in ""|auto) lang="$locale" ;; esac
    case "$lang:$locale:$TERM" in
        ko*:*[Uu][Tt][Ff]-8*:*|ko*:*[Uu][Tt][Ff]8*:*)
            case "$TERM" in linux|vt[0-9]*|cons25) echo "$1" >&2 ;; *) echo "$2" >&2 ;; esac ;;
        *) echo "$1" >&2 ;;
    esac
}

# Who decides, in order: administrator block, user off, user on, server-wide on (not root)
[ -e /etc/exdexex/tui-disabled ] && exit 0
if [ -e "$conf/tui-autostart-off" ]; then exit 0
elif [ -e "$conf/tui-autostart-on" ]; then :
elif [ -e /etc/exdexex/tui-autostart ] && [ "$(id -u)" != 0 ]; then :
else exit 0
fi

# Three failed starts within 10 minutes stop the autostart until --reset or an upgrade
failures="$conf/tui-failures"
stamp=$(stat -c %Y "$tui" 2>/dev/null)
now=$(date +%s)
if [ -f "$failures" ]; then
    if [ "$(head -n 1 "$failures")" != "$stamp" ]; then
        rm -f "$failures"
    elif [ "$(tail -n +2 "$failures" | awk -v t=$((now - 600)) '$1 > t' | wc -l)" -ge 3 ]; then
        say "exdexex-tui failed to start 3 times; autostart is paused. Run 'exdexex-tui --reset' to try again." \
            "exdexex-tui가 3번 시작하지 못해 자동 시작을 멈췄습니다. 다시 시도하려면 'exdexex-tui --reset'을 실행하세요."
        exit 0
    fi
fi

saved=$(stty -g 2>/dev/null)
rundir="${XDG_RUNTIME_DIR:-$conf}"
[ -d "$rundir" ] && [ -w "$rundir" ] || rundir=/tmp
ready="$rundir/exdexex-tui-ready.$$"
rm -f "$ready"

restore() {
    [ -n "$saved" ] && stty "$saved" 2>/dev/null
    printf '\033[?2026l\033[0m\033[?1000l\033[?1002l\033[?1003l\033[?1006l\033[?2004l\033[?1l\033>\033[0 q\033[?7h\033[?25h\033[?1049l'
}
trap 'restore; rm -f "$ready"; exit 0' HUP TERM
# A handler instead of ignoring: ignored signals would be inherited by the shell inside
trap ':' INT QUIT TSTP

if EXDEXEX_TUI_READY="$ready" "$tui"; then status=0; else status=$?; fi
rm -f "$ready"
restore

case $status in
    42) rm -f "$failures"; exit 42 ;;
    10|0) rm -f "$failures"; exit 0 ;;
    *)
        mkdir -p "$conf" 2>/dev/null
        if [ ! -f "$failures" ]; then echo "$stamp" > "$failures" 2>/dev/null; fi
        echo "$now" >> "$failures" 2>/dev/null
        say "exdexex-tui stopped unexpectedly (status $status); continuing with the normal shell." \
            "exdexex-tui가 예기치 않게 종료되어(상태 $status) 일반 셸로 계속합니다."
        exit 0
        ;;
esac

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
[ "$EXDEXEX_TUI" != 0 ] || exit 0

here=$(dirname "$(readlink -f "$0")")
tui="$here/exdexex-tui"
[ -x "$tui" ] || exit 0

conf="${XDG_CONFIG_HOME:-$HOME/.config}"
case "$conf" in /*) ;; *) conf="$HOME/.config" ;; esac
conf="$conf/exDEXex"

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
        echo "exdexex-tui failed to start 3 times; autostart is paused. Run 'exdexex-tui --reset' to try again." >&2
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
        echo "exdexex-tui stopped unexpectedly (status $status); continuing with the normal shell." >&2
        exit 0
        ;;
esac

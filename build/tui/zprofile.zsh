# exdexex-tui begin
# exDEXex terminal interface on interactive SSH logins; see exdexex-tui --help
if [[ -o interactive && -x /opt/exDEXex/tui/launch.sh ]]; then
    /opt/exDEXex/tui/launch.sh
    [[ $? -eq 42 ]] && exit 0
fi
# exdexex-tui end

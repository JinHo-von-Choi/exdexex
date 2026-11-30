# exDEXex terminal interface on interactive SSH logins; see exdexex-tui --help
if status is-login; and status is-interactive; and test -x /opt/exDEXex/tui/launch.sh
    /opt/exDEXex/tui/launch.sh
    if test $status -eq 42
        exit 0
    end
end

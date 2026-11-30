# exDEXex terminal interface on interactive SSH logins; see exdexex-tui --help
if status is-login; and status is-interactive; and test -x /opt/exDEXex/tui/launch.sh
    /opt/exDEXex/tui/launch.sh
    # In a sourced file, exit only stops reading the file; exec ends the login shell
    if test $status -eq 42
        exec true
    end
end

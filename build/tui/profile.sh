# exDEXex terminal interface on interactive SSH logins (bash, sh).
# Off unless turned on with exdexex-tui --enable-autostart; see exdexex-tui --help.
case $- in
    *i*)
        if [ -x /opt/exDEXex/tui/launch.sh ]; then
            /opt/exDEXex/tui/launch.sh
            [ $? -eq 42 ] && exit 0
        fi
        ;;
esac

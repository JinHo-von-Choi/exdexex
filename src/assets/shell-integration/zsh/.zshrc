__exdexex_enter
# The system's zshrc may have put the history next to ZDOTDIR
[[ $HISTFILE == $__exdexex_dir/* ]] && HISTFILE=${ZDOTDIR:-$HOME}/${HISTFILE:t}
[[ -r ${ZDOTDIR:-$HOME}/.zshrc ]] && . ${ZDOTDIR:-$HOME}/.zshrc
__exdexex_leave
[[ -o login ]] || __exdexex_finish

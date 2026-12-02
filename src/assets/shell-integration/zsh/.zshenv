# exDEXex starts zsh with ZDOTDIR set to this folder. Each file here reads the user's own
# file of the same name with the user's ZDOTDIR, so their setup works as usual.
__exdexex_dir=$ZDOTDIR
__exdexex_enter() {
    if [[ -n $EXDEXEX_ZDOTDIR ]]; then ZDOTDIR=$EXDEXEX_ZDOTDIR; else unset ZDOTDIR; fi
}
__exdexex_leave() {
    typeset -g EXDEXEX_ZDOTDIR=${ZDOTDIR:-}
    export ZDOTDIR=$__exdexex_dir
}
__exdexex_finish() {
    __exdexex_enter
    unset EXDEXEX_ZDOTDIR
    . $__exdexex_dir/../hooks.zsh
    unfunction __exdexex_enter __exdexex_leave __exdexex_finish
}
__exdexex_enter
[[ -r ${ZDOTDIR:-$HOME}/.zshenv ]] && . ${ZDOTDIR:-$HOME}/.zshenv
__exdexex_leave

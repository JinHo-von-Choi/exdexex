# Startup file of local bash shells in exDEXex (bash --rcfile). It reads the files a login
# shell reads, then adds the shell integration.
[ -r /etc/profile ] && . /etc/profile
if [ -r ~/.bash_profile ]; then . ~/.bash_profile
elif [ -r ~/.bash_login ]; then . ~/.bash_login
elif [ -r ~/.profile ]; then . ~/.profile
fi
. "${BASH_SOURCE[0]%/*}/hooks.bash"

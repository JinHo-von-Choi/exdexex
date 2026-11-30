#!/bin/bash

# Delete the link to the binary
# update-alternatives --remove <name> <path>: 'path' must be the registered alternative binary,
# not the generic symlink — see https://man7.org/linux/man-pages/man1/update-alternatives.1.html
if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
else
    rm -f '/usr/bin/${executable}'
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Remove and unload apparmor profile.
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  # Unload the profile from the running kernel before deleting the file so the
  # policy is not left enforced until the next reboot.  Mirror the chroot guard
  # used in the after-install script — live AppArmor operations are not
  # meaningful inside a chroot.
  # https://wiki.debian.org/AppArmor/HowToUse
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi
# exDEXex terminal interface: remove the command and the SSH login hooks.
# On upgrades the new package's install script puts them back.
rm -f '/usr/bin/exdexex-tui' /etc/profile.d/zz-exdexex-tui.sh /etc/fish/conf.d/exdexex-tui.fish
if [ -f /etc/zsh/zprofile ]; then
  sed -i '/^# exdexex-tui begin$/,/^# exdexex-tui end$/d' /etc/zsh/zprofile
fi
# Settings and the GeoIP database created at run time go away on purge only
if [ "$1" = "purge" ]; then
  rm -rf /etc/exdexex /var/lib/exdexex
fi

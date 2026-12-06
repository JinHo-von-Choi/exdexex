# Changelog

## 0.11.0

### New

- SFTP on servers without the `posix-rename` extension: when the connection drops while a file is saved or uploaded, the backup left on the server (`<name>.exdexex-bak`) is reported the next time the host is connected, with where the original and the new content are.

### Fixed

- Saving over SFTP on such servers failed when an earlier backup of the same file was still there. The new backup now takes the next free name.

## 0.10.2

### Fixed

- The `.deb` package did not start on systems with only base packages: `libgbm1` was missing from its dependencies, and Ubuntu 24.04 could install the wrong sound library.

## 0.10.1

### Fixed

- Screen reader mode: keys typed in the terminal reach the shell, and the focus is announced at the start. The on-screen keyboard, clock and globe are no longer read out.
- Failed commands are announced each time.
- PowerShell records commands when a screen reader is running.

## 0.10.0

### New

- Command blocks in the terminal: exit codes, run times, recent commands in the HUD, copying the output of one command. Shell integration for bash, zsh, fish and PowerShell, and for servers.
- Lost SSH connections are made again in the same pane, with its tunnels and files. Hosts can attach to a `tmux` or `zellij` session.
- Extensions: themes, keyboard layouts, snippets, runbooks and HUD widgets, from a signed catalog, a file or a team folder.
- Runbooks: commands run step by step in one session.
- Sync of hosts, snippets and runbooks through a folder.
- Images in the terminal (Sixel and the iTerm2 protocol).
- Keyboard control of the whole interface, screen reader mode, reduced motion and a high contrast theme.

### Changed

- Updates are installed only with a valid signature.
- Pasted text has its control characters removed, and several lines are confirmed when they could run at once.
- Links that programs put into their output show their address before they open.
- The window makes no network requests of its own, and release builds switch off debugging entry points of Electron.
- The Korean interface font is NanumSquare Neo.

### Fixed

- With broadcast on, characters typed slowly did not reach the other panes.
- Links of programs (OSC 8) did not open.
- `ProxyJump` with several hosts used only the first one.
- A jump host that no longer existed was skipped without notice.
- Importing `~/.ssh/config` again removed the tunnels and colors of hosts.
- Canceling a one-time code question left the connection waiting.
- The en-WORKMAN keyboard layout did not load.

## 0.2.0

- Tabs, split panes and three screen layouts. Shells keep running when the interface reloads.
- SSH workbench: hosts, jump hosts, SFTP files, port forwarding, snippets, encrypted secrets and server panels.
- The window runs without Node.js access.

## 0.1.1

- Updates from inside the app.

## 0.1.0

- Korean interface, and `exdexex-tui` for servers.

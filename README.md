<p align="right"><strong>English</strong> | <a href="README.ko.md">한국어</a></p>

<p align="center"><img width="600" alt="exDEXex" src="media/logo.svg"></p>

exDEXex is a fullscreen terminal emulator and system monitor with a sci-fi interface, and a workbench for servers you reach over SSH. It runs on Linux, Windows and macOS. The name is pronounced "ex-dex-ex".

## History

The interface goes back to [DEX-UI](https://github.com/seenaburns/dex-ui) by Seena Burns, a design study modeled on the screens of the film TRON: Legacy. In 2017 [Squared](https://github.com/GitSquared) turned the idea into an everyday terminal application, [eDEX-UI](https://github.com/GitSquared/edex-ui). After eDEX-UI was archived, [andreas-hartmann](https://github.com/andreas-hartmann) continued it as [xDEX-UI](https://github.com/andreas-hartmann/xdex-ui). exDEXex is a fork of xDEX-UI. It adds split panes, an SSH workbench, a Korean interface, in-app updates, extensions and a window that runs without Node.js access.

## Features

- Terminal with tabs and split panes. Programs such as `vim`, `htop` and `less` work as in any terminal emulator.
- Panels for CPU, memory, processes and network traffic, and a globe that shows where your connections go.
- SSH workbench: saved hosts, jump hosts, an SFTP file panel, port forwarding (`-L`, `-R`, `-D`) and command snippets. While an SSH pane has the focus, the panels show that server.
- Commands shown as blocks: exit code, run time, a list of recent commands, copying one command's output.
- Lost SSH connections come back in the same pane, also inside a `tmux` or `zellij` session.
- Extensions: themes, keyboards, snippets, runbooks and HUD widgets from a signed catalog.
- Images in the terminal (Sixel and the iTerm2 protocol).
- A file panel that follows the directory of the shell.
- On-screen keyboard and touch screen support.
- Keyboard control of the whole interface, screen reader mode, reduced motion and a high contrast theme.
- 22 themes, keyboard layouts, custom CSS and sound effects.
- Interface in English and Korean.

## Download

Get the latest version from [Releases](https://github.com/JinHo-von-Choi/exdexex/releases):

| System | File |
|-|-|
| Linux (x64, arm64) | `.deb` package or AppImage. Ubuntu 22.04+ and Debian 12+ |
| Windows (x64) | `exDEXex-Windows-x64.exe` installer |
| macOS (x64) | `exDEXex-macOS-x64.dmg` disk image |

The files are not code-signed, so Windows and macOS warn on the first start:

- **macOS**: move exDEXex to Applications and open it once. Then open System Settings → Privacy & Security, scroll down and choose **Open Anyway**. On Apple silicon it runs with Rosetta 2.
- **Windows**: choose **More info**, then **Run anyway**.

To run the AppImage, make it executable first: `chmod +x exDEXex-Linux-*.AppImage`.

Builds of every commit are on [GitHub Actions](https://github.com/JinHo-von-Choi/exdexex/actions), under the artifacts of each run.

## Configuration

Settings are stored in `~/.config/exDEXex/` on Linux, `%APPDATA%\exDEXex` on Windows and `~/Library/Application Support/exDEXex` on macOS. The files are created on the first start.

| File | Contents |
|-|-|
| `settings.json` | General settings. `Ctrl+Shift+S` opens them in a form. |
| `shortcuts.json` | Keyboard shortcuts. `Ctrl+Shift+K` lists them. |
| `hosts.json` | Saved SSH hosts and their tunnels, without passwords |
| `vault.secrets.enc` | Saved SSH passwords and key passphrases, encrypted |
| `known_hosts` | Host keys you trusted in exDEXex |
| `snippets.json`, `runbooks.json` | Command snippets and runbooks |
| `extensions/`, `extensions.json` | Installed extensions |
| `workspace.json` | Tabs and panes, restored at the next start |
| `themes/`, `keyboards/` | Themes and on-screen keyboard layouts |

`language` in `settings.json` sets the interface language: `auto` (default) follows the system, `en` and `ko` choose one.

If something goes wrong, check whether it still happens with default settings: move this folder away and start exDEXex again.

## SSH workbench

| Shortcut | Action |
|-|-|
| `Ctrl+Shift+T` | New tab in the directory of the focused pane |
| `Ctrl+Shift+D` / `Ctrl+Shift+E` | Split the pane to the right / below |
| `Ctrl+Shift+W` | Close the focused pane |
| `Ctrl+Shift+N` / `Ctrl+Shift+Z` | Next pane / show the pane over the whole tab |
| `Ctrl+Shift+B` | Type into all panes of the tab at once. Asks first when a host is tagged `production`. |
| `Ctrl+Shift+M` | Screen layout: full HUD, workbench (no on-screen keyboard), zen (terminal only) |
| `Ctrl+Shift+O` / `Ctrl+Shift+J` | Search the saved hosts and connect / host list |
| `Ctrl+Shift+R` | Port forwarding |
| `Ctrl+Shift+U` / `Ctrl+Shift+Q` | Command snippets / runbooks |
| `Ctrl+Shift+↑` / `Ctrl+Shift+↓` | Previous / next command in the terminal |
| `Ctrl+Shift+X` | Last failed command |
| `Ctrl+Shift+A` | Extensions |
| `Ctrl+F6` / `Ctrl+Shift+F6` | Next / previous area: terminal, tabs, recent commands, files, widgets |
| `Ctrl+Shift+G` | Search the terminal output |

**Hosts.** Add hosts in the host list, or import them from `~/.ssh/config` (`Host`, `HostName`, `Port`, `User`, `IdentityFile`, `ProxyJump`). A host can pass several jump hosts in order. exDEXex signs in with the SSH agent, key files or a password. A new host key is shown with its fingerprint before you trust it. If a server's key changes, exDEXex does not connect until you type `yes` to accept the new key. `~/.ssh/known_hosts` is read but never changed.

**Saved secrets.** Passwords and passphrases you choose to remember are encrypted with AES-256-GCM. The key is protected by the system keyring (Windows, macOS, GNOME Keyring or KWallet). Without a keyring, exDEXex asks for a master password the first time a saved secret is needed. The secrets lock again after 30 minutes without use. **Export vault** and **Import vault** in the host list move hosts and secrets to another computer in a `.exdexvault` file, protected by a password you choose for the file.

**Files.** While an SSH pane has the focus, the file panel shows the server's files over SFTP. Click a text file to edit it. Right click a file to download, rename, change permissions or delete it. Drop files on the panel to upload them. The panel follows the shell's directory when the server has the shell integration.

**Shell integration.** Local bash (4.4 or later; the bash of macOS is older), zsh, fish and PowerShell report their commands to the terminal by themselves. Your startup files are read as usual. Turn it off with `"shellIntegration": false`. For a server, connect to it, then press **Shell integration** in the host list. It shows the files it changes and can be removed the same way. Commands inside `tmux` or `zellij` are not shown as blocks.

**Reconnecting.** When a connection is lost, the pane stays and connects again by itself. If signing in needs your input, press Enter. Tunnels and the file panel come back too. With **Attach to session** in a host's settings, programs on the server keep running meanwhile. `"reconnectOnStart": false` keeps SSH panes of the last run unconnected until you press Enter.

**Pasting.** Control characters are removed from pasted text. Several lines are shown first when they could run at once, when they go to several panes, or when the host has the tag `production`. Links that programs put into their output show their real address before they open.

**Runbooks.** A runbook is a list of steps. Each step runs when you press its button, always in the pane where you started the runbook.

**Sync.** Choose a folder under **Sync** in the settings, for example of Syncthing or a cloud drive. Hosts, snippets and runbooks are then the same on all computers that use it. Passwords and key paths are never shared. If a sync changes the address of a host, exDEXex asks before it signs in.

**Port forwarding.** Tunnels are saved with a host and started in the port forwarding window: local (`-L`), remote (`-R`) and SOCKS5 (`-D`, without authentication). They listen on `127.0.0.1` unless you choose another address and confirm it. A tunnel keeps running after its pane is closed.

## Extensions

Open the extensions window with `Ctrl+Shift+A`. **Browse** shows the [catalog](https://github.com/JinHo-von-Choi/exdexex-catalog). **Share** makes a package from your own theme, snippets and runbooks.

Themes, keyboards, snippets and runbooks contain no code. Widgets do: each runs in a process of its own, sees only what you allow, and has no network access. The catalog is signed, and packages that turn out to be harmful are turned off. Start with `--disable-extensions` to run without extensions.

A team can share packages in a folder of its own, for example a clone of a private repository: set `teamFolder` and `teamKey` in the settings. [docs/extensions.md](docs/extensions.md) explains how to make packages, widgets and team folders.

## Updates

exDEXex checks for a new release at start and offers to install it. **Check for updates** in the settings window checks on demand. An update is installed only when it is newer, its list of files has a valid signature, and the file matches the list. Then:

- `.deb`: installs the package after asking for the administrator password, and restarts.
- AppImage: replaces the AppImage file with the new version and restarts.
- Windows: starts the installer.
- macOS: opens the disk image. Drag the new version into Applications.

## Terminal interface over SSH

The Linux `.deb` package also installs `exdexex-tui`, the same interface drawn with text characters around a shell. It is meant for servers you log in to over SSH and needs no display server.

- `exdexex-tui` starts it in the current terminal. `exit` ends it.
- `F12` opens the menu: enlarge the shell, change the glyph style, or go back to the plain shell.
- Full-screen programs get the whole terminal while they run.
- The language follows the locale the SSH client sends (`LC_ALL`, `LC_MESSAGES`, `LANG`). `"language": "ko"` or `"en"` in `~/.config/exDEXex/tui.json` overrides it.

Autostart on interactive SSH logins is off by default:

```sh
sudo exdexex-tui --enable-autostart          # all users except root
exdexex-tui --enable-autostart --user        # only you
exdexex-tui --disable-autostart --user       # turn it off for you
sudo exdexex-tui --update-geoip              # locations on the globe (GeoLite2)
exdexex-tui --update                         # install the latest .deb release
```

Autostart applies only to interactive logins with bash, sh, zsh or fish; `scp`, `rsync` and `ssh host command` are not affected. If it fails, the login continues with the normal shell. After three failures in ten minutes it pauses until `exdexex-tui --reset`. To skip it once, run `ssh -t host 'EXDEXEX_TUI=0 exec $SHELL -l'`. To turn it off for everyone, create `/etc/exdexex/tui-disabled`. It does not start when you connect from an exDEXex window. `exdexex-tui --help` lists all options.

## Development

Run from source on Linux or macOS (macOS needs the Xcode command line tools):

```sh
npm run install-linux
npm run start
```

On Windows, run `npm run install-windows` and `npm run start` in a terminal opened as administrator.

The interface scripts are bundled into `src/renderer/dist/renderer.js`, and `npm run start` builds the bundle first. To rebuild it alone, run `node tools/build-renderer.js`. The window has no Node.js access. It reaches the system only through `src/preload/bridge.js`, and the main process checks every request.

Tests:

```sh
npm --prefix src test                                   # unit tests
tests/integration/setup.sh /tmp/exdexex-it              # two SSH servers in Docker
EXDEXEX_APP=/opt/exDEXex/exdexex EXDEXEX_IT_WORK=/tmp/exdexex-it \
    xvfb-run -a npm run test-integration                # drives the installed app
tests/integration/teardown.sh
node tools/latency.js                                   # input latency of the terminal
```

Release builds switch off the interface the integration test uses. To test an installed package, allow it in that copy first: `sudo node_modules/.bin/electron-fuses write --app /opt/exDEXex/exdexex EnableNodeCliInspectArguments=on`

Build packages with `npm install`, then `npm run build-linux`, `build-windows` or `build-darwin`. Native modules can only be built for the system you build on. The results are in `dist/`. For Linux packages that run on Ubuntu 22.04 and later, build inside Ubuntu 22.04:

```sh
docker run --rm -e HOST_UID=$(id -u) -e HOST_GID=$(id -g) -v "$PWD":/work -w /work ubuntu:22.04 tools/build-linux-in-container.sh x64
```

## Credits

- [Seena Burns](https://github.com/seenaburns): DEX-UI, the original design
- [Squared](https://github.com/GitSquared): eDEX-UI
- [andreas-hartmann](https://github.com/andreas-hartmann): xDEX-UI
- [IceWolf](https://soundcloud.com/iamicewolf): sound effects
- [PixelyIon](https://github.com/PixelyIon): early Windows support in eDEX-UI
- [Rob Scanlon](https://github.com/arscan): [ENCOM Globe](https://github.com/arscan/encom-globe)
- Libraries: [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation), [SmoothieCharts](https://github.com/joewalnes/smoothie), [ssh2](https://github.com/mscdex/ssh2) and [others](https://github.com/JinHo-von-Choi/exdexex/network/dependencies)

## License

[GPL-3.0](LICENSE). The bundled Hangul fonts, based on NanumSquare Neo and D2Coding, are under the SIL Open Font License 1.1 (see `src/assets/fonts_hangul`).

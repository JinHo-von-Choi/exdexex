<p align="right"><strong>English</strong> | <a href="README.ko.md">한국어</a></p>

<p align="center"><img width="600" alt="exDEXex" src="media/logo.svg"></p>

exDEXex is a fullscreen terminal emulator and system monitor with a sci-fi interface, and a workbench for servers you reach over SSH. It runs on Linux, Windows and macOS. The name is pronounced "ex-dex-ex".

## History

The interface goes back to [DEX-UI](https://github.com/seenaburns/dex-ui) by Seena Burns, a design study modeled on the screens of the film TRON: Legacy. In 2017 [Squared](https://github.com/GitSquared) turned the idea into an everyday terminal application, [eDEX-UI](https://github.com/GitSquared/edex-ui). After eDEX-UI was archived, [andreas-hartmann](https://github.com/andreas-hartmann) continued it as [xDEX-UI](https://github.com/andreas-hartmann/xdex-ui). exDEXex is a fork of xDEX-UI. It adds split panes, an SSH workbench, a Korean interface, in-app updates and a window that runs without Node.js access.

## Features

- Terminal with tabs and split panes. Programs such as `vim`, `htop` and `less` work as in any terminal emulator.
- Panels for CPU, memory, processes and network traffic, and a globe that shows where your connections go.
- SSH workbench: saved hosts, jump hosts, an SFTP file panel, port forwarding (`-L`, `-R`, `-D`) and command snippets. While an SSH pane has the focus, the panels show that server.
- A file panel that follows the directory of the shell.
- On-screen keyboard and touch screen support.
- 21 themes, keyboard layouts, custom CSS and sound effects.
- Interface in English and Korean.

## Download

Get the latest version from [Releases](https://github.com/JinHo-von-Choi/exdexex/releases):

| System | File |
|-|-|
| Linux (x64, arm64) | `.deb` package or AppImage. Ubuntu 22.04+ and Debian 12+ |
| Windows (x64) | `exDEXex-Windows-x64.exe` installer |
| macOS (x64) | `exDEXex-macOS-x64.dmg` disk image |

The files are not code-signed. Windows and macOS warn about this on the first start. To run the AppImage, make it executable first: `chmod +x exDEXex-Linux-*.AppImage`.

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
| `snippets.json` | Command snippets |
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
| `Ctrl+Shift+U` | Command snippets |
| `Ctrl+Shift+G` | Search the terminal output |

**Hosts.** Add hosts in the host list, or import them from `~/.ssh/config` (`Host`, `HostName`, `Port`, `User`, `IdentityFile`, `ProxyJump`). exDEXex signs in with the SSH agent, key files or a password. A new host key is shown with its fingerprint before you trust it. If a server's key changes, exDEXex does not connect until you type `yes` to accept the new key. `~/.ssh/known_hosts` is read but never changed.

**Saved secrets.** Passwords and passphrases you choose to remember are encrypted with AES-256-GCM. The key is protected by the system keyring (Windows, macOS, GNOME Keyring or KWallet). Without a keyring, exDEXex asks for a master password the first time a saved secret is needed. The secrets lock again after 30 minutes without use. **Export vault** and **Import vault** in the host list move hosts and secrets to another computer in a `.exdexvault` file, protected by a password you choose for the file.

**Files.** While an SSH pane has the focus, the file panel shows the server's files over SFTP. Click a text file to edit it. Right click a file to download, rename, change permissions or delete it. Drop files on the panel to upload them. The panel follows the shell's directory when the shell reports it. For bash, add this line to `~/.bashrc` on the server:

```sh
PROMPT_COMMAND='printf "\033]7;file://%s%s\033\\" "$HOSTNAME" "$PWD"'
```

**Port forwarding.** Tunnels are saved with a host and started in the port forwarding window: local (`-L`), remote (`-R`) and SOCKS5 (`-D`, without authentication). They listen on `127.0.0.1` unless you choose another address and confirm it. A tunnel keeps running after its pane is closed.

## Updates

exDEXex checks for a new release at start and offers to install it. **Check for updates** in the settings window checks on demand. The download is verified against the SHA-256 digest published with the release, then:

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
```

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

[GPL-3.0](LICENSE). The bundled Hangul fonts, based on IBM Plex Sans KR and D2Coding, are under the SIL Open Font License 1.1 (see `src/assets/fonts_hangul`).

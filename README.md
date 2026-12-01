<p align="right"><strong>English</strong> | <a href="README.ko.md">한국어</a></p>

exDEXex is a fullscreen, cross-platform terminal emulator and system monitor that looks and feels like a sci-fi computer interface. It is based on <a href="https://github.com/andreas-hartmann/xdex-ui">xDEX-UI</a>, an updated fork of the archived <a href="https://github.com/GitSquared/edex-ui">eDEX-UI</a> project. The name is pronounced "ex-dex-ex".

---

<a href="https://youtu.be/BGeY1rK19zA">
  <img align="right" width="400" alt="Demo on YouTube" src="media/youtube-demo-teaser.gif">
</a>

Heavily inspired from the [TRON Legacy movie effects](https://web.archive.org/web/20170511000410/http://jtnimoy.com/blogs/projects/14881671) (especially the [Board Room sequence](https://gmunk.com/TRON-Board-Room)), the eDEX-UI project was originally meant to be *"[DEX-UI](https://github.com/seenaburns/dex-ui) with less « art » and more « distributable software »"*. exDEXex is an effort to continue that project.

While keeping a futuristic look and feel, it strives to maintain a certain level of functionality and to be usable in real-life scenarios, with the larger goal of bringing science-fiction UXs to the mainstream.

<br>

It might or might not be a joke taken too seriously.


---

<p align="center">
  <em>Jump to: <br><a href="#features">Features</a> — <a href="#screenshots">Screenshots</a> — <a href="#qa">Questions & Answers</a> — <strong><a href="#how-do-i-get-it">Download</a></strong> — <a href="#featured-in">Featured In</a> — <a href="#useful-commands-for-the-nerds">Contributor Instructions</a> — <a href="#credits">Credits</a></em>
</p>

## Features
- Fully featured terminal emulator with tabs, split panes, colors, mouse events, and support for `curses` and `curses`-like applications.
- SSH workbench: saved hosts, jump hosts, an SFTP file panel, port forwarding (`-L`, `-R`, `-D`) and command snippets. While an SSH pane has the focus, the system panels show that server.
- Real-time system (CPU, RAM, swap, processes) and network (GeoIP, active connections, transfer rates) monitoring.
- Full support for touch-enabled displays, including an on-screen keyboard.
- Directory viewer that follows the CWD (current working directory) of the terminal.
- Advanced customization using themes, on-screen keyboard layouts, CSS injections. See the [wiki](https://github.com/andreas-hartmann/xdex-ui/wiki) for more info.
- Optional sound effects made by a talented sound designer for maximum hollywood hacking vibe.
- Interface text in English and Korean.

## Screenshots
![Default screenshot](media/screenshot_default.png)

_[neofetch](https://github.com/dylanaraps/neofetch) on eDEX-UI 2.2 with the default "tron" theme & QWERTY keyboard_

![Blade screenshot](media/screenshot_blade.png)

_Checking out available themes in [exDEXex's config dir](https://github.com/andreas-hartmann/xdex-ui/wiki/userData) with [`ranger`](https://github.com/ranger/ranger) on eDEX-UI 2.2 with the "blade" theme_

![Disrupted screenshot](media/screenshot_disrupted.png)

_[cmatrix](https://github.com/abishekvashok/cmatrix) on eDEX-UI 2.2 with the experimental "tron-disrupted" theme, and the user-contributed DVORAK keyboard_

![Horizon screenshot](media/screenshot_horizon.png)

_Editing eDEX-UI source code with `nvim` on eDEX-UI 2.2 with the custom [`horizon-full`](https://github.com/GitSquared/horizon-edex-theme) theme_

## Q&A
#### How do I get it?
Click on the little badges under the exDEXex logo at the top of this page, or go to the [Releases](https://github.com/JinHo-von-Choi/exdexex/releases) tab, or download it through [one of the available repositories](https://repology.org/project/edex-ui/versions) (Homebrew, AUR...).

Public release binaries are unsigned ([why](https://gaby.dev/posts/code-signing)). On Linux, you will need to `chmod +x` the AppImage file in order to run it.
#### I have a problem!
Search through the [Issues](https://github.com/JinHo-von-Choi/exdexex/issues) to see if yours has already been reported. If you're confident it hasn't been reported yet, feel free to open up a new one. If you see your issue and it's been closed, it probably means that the fix for it will ship in the next version, and you'll have to wait a bit.
#### Can you disable the keyboard/the filesystem display?
You can't disable them (yet) but you can hide them. See the `tron-notype` theme.
#### Why is the file browser saying that "Tracking Failed"? (Windows only)
On Linux and macOS, eDEX tracks where you're going in your terminal tab to display the content of the current folder on-screen.
Sadly, this is technically impossible to do on Windows right now, so the file browser reverts back to a "detached" mode. You can still use it to browse files & directories and click on files to input their path in the terminal.

<img width="220" src="https://78.media.tumblr.com/35d4ef4447e0112f776b629bffd99188/tumblr_mk4gf8zvyC1s567uwo1_500.gif" />


## Featured in...
- [Linux Uprising Blog](https://www.linuxuprising.com/2018/11/edex-ui-fully-functioning-sci-fi.html)
- [My post on r/unixporn](https://www.reddit.com/r/unixporn/comments/9ysbx7/oc_a_little_project_that_ive_been_working_on/)
- [Korben article (in french)](https://korben.info/une-interface-futuriste-pour-vos-ecrans-tactiles.html)
- [Hacker News](https://news.ycombinator.com/item?id=18509828)
- [This tweet that made me smile](https://twitter.com/mikemaccana/status/1065615451940667396)
- [BoingBoing article](https://boingboing.net/2018/11/23/simulacrum-sf.html) - Apparently i'm a "French hacker"
- [OReilly 4 short links](https://www.oreilly.com/ideas/four-short-links-23-november-2018)
- [Hackaday](https://hackaday.com/2018/11/23/look-like-a-movie-hacker/)
- [Developpez.com (another french link)](https://www.developpez.com/actu/234808/Une-application-de-bureau-ressemble-a-une-interface-d-ordinateur-de-science-fiction-inspiree-des-effets-du-film-TRON-Legacy/)
- [GitHub Blog's Release Radar November 2018](https://blog.github.com/2018-12-21-release-radar-november-2018/)
- [opensource.com Productive Tools for 2019](https://opensource.com/article/19/1/productivity-tool-edex-ui)
- [O'Reilly 4 short links (again)](https://www.oreilly.com/radar/four-short-links-7-july-2020/)
- [LinuxLinks](https://www.linuxlinks.com/linux-candy-edex-ui-sci-fi-computer-terminal-emulator-system-monitor/)
- [Linux For Everyone (Youtube)](https://www.youtube.com/watch?v=gbzqCAjm--g)
- [BestOfJS Rising Stars 2020](https://risingstars.js.org/2020/en#edex-ui)
- [The Geek Freaks (Youtube/German)](https://youtu.be/TSjMIeLG0Sk)
- [JSNation Open Source Awards 2021](https://osawards.com/javascript/#nominees) (Nominee - Fun Side Project of the Year)

## Configuration

After launching exDEXex for the first time, default configuration files will be created in `$HOME/.config/exDEXex/`.

`settings.json`: General settings.
`shortcuts.json`: Keyboard shortcuts.
`hosts.json`: Saved SSH hosts and their tunnels (no passwords).
`vault.secrets.enc`: Saved SSH passwords and key passphrases, encrypted (see [SSH workbench](#ssh-workbench)).
`known_hosts`: Host keys you trusted in exDEXex. `~/.ssh/known_hosts` is read but never changed.
`snippets.json`: Command snippets.
`workspace.json`: Tabs and panes, restored at the next start.

The interface is available in English and Korean. `language` in `settings.json` (also in the settings editor) chooses it: `auto` (default) follows the system language, `en` and `ko` pick one.

When reporting an issue, please test to see if it also occurs after deleting this directory to have it recreated with default settings (create a backup first).

## SSH workbench

Default keyboard shortcuts (change them in `shortcuts.json`; `Ctrl+Shift+K` lists them all):

| Shortcut | Action |
|-|-|
| `Ctrl+Shift+T` | New tab in the directory of the focused pane |
| `Ctrl+Shift+D` / `Ctrl+Shift+E` | Split the pane to the right / below |
| `Ctrl+Shift+W` | Close the focused pane |
| `Ctrl+Shift+N` / `Ctrl+Shift+Z` | Next pane / show the pane over the whole tab |
| `Ctrl+Shift+B` | Type into all panes of the tab at once (asks first when a host is tagged `production`) |
| `Ctrl+Shift+M` | Screen layout: full HUD, workbench (no on-screen keyboard), zen (terminal only) |
| `Ctrl+Shift+O` / `Ctrl+Shift+J` | Search the saved hosts and connect / host list |
| `Ctrl+Shift+R` | Port forwarding |
| `Ctrl+Shift+U` | Command snippets |
| `Ctrl+Shift+G` | Search the terminal output |

**Hosts.** Add hosts in the host list, or import them from `~/.ssh/config` (`Host`, `HostName`, `Port`, `User`, `IdentityFile`, `ProxyJump`). exDEXex signs in with the SSH agent, key files (it asks for the passphrase) or a password. A new host key is shown with its fingerprint before you trust it; a changed key is refused until you confirm it by typing `yes`.

**Saved secrets.** Passwords and passphrases you choose to remember are encrypted with AES-256-GCM. The key is protected by the system keyring (Windows, macOS, GNOME Keyring or KWallet). Where there is none, exDEXex asks for a master password once per session. **Export vault** and **Import vault** in the host list move the hosts and secrets to another computer in a `.exdexvault` file protected by a password of its own.

**Files.** While an SSH pane has the focus, the file panel shows the server's files over SFTP: open a text file to edit it, right click for download, rename, permissions, new folder and delete, and drop files on the panel to upload them. The panel follows the shell's directory when the server's shell reports it. For bash, add to `~/.bashrc` on the server:

```sh
PROMPT_COMMAND='printf "\033]7;file://%s%s\033\\" "$HOSTNAME" "$PWD"'
```

**Port forwarding.** Tunnels belong to a host and start in the port forwarding window: local (`-L`), remote (`-R`) and SOCKS5 (`-D`, without authentication). They listen on `127.0.0.1` unless you choose another address and confirm it, and they keep running after the pane closes.

## Updates

exDEXex checks GitHub for a new release when it starts and offers to install it. To check yourself, press **Check for updates** in the settings editor. **Update now** downloads the installer for your system, checks it against the SHA-256 digest published with the release, and installs it:

- `.deb` package: asks for the administrator password (polkit), installs the package, and restarts exDEXex.
- AppImage: replaces the AppImage file and restarts exDEXex.
- Windows: starts the installer and closes exDEXex.
- macOS: opens the disk image; quit exDEXex and drag the new copy into Applications.

Over SSH, `exdexex-tui --check-update` compares the installed version with the latest release, and `exdexex-tui --update` downloads and installs the latest `.deb` package with `sudo`.

## Terminal interface over SSH

The Linux `.deb` package also installs `exdexex-tui`: the same interface drawn with text characters around a real shell, for when you connect to a machine over SSH. It needs no display server, but the package's GUI libraries (GTK, X11, ALSA) must be installed, which the package dependencies take care of. It runs on Ubuntu 22.04+ and Debian 12+.

- `exdexex-tui` starts it in the current terminal. `exit` in its shell ends it.
- `F12` opens the menu: enlarge the shell, change the glyphs (braille, blocks, ASCII), or go back to the plain shell.
- Full-screen programs such as `vim`, `less` and `htop` get the whole terminal while they run.
- The language follows the locale (`LC_ALL`, `LC_MESSAGES`, `LANG`) that the SSH client sends. To choose it yourself, set `"language": "ko"` or `"en"` in `~/.config/exDEXex/tui.json`. Korean needs a UTF-8 locale; on the Linux text console the interface stays in English.

To start it automatically on interactive SSH logins (off by default):

```sh
sudo exdexex-tui --enable-autostart          # all users except root
exdexex-tui --enable-autostart --user        # only you
exdexex-tui --disable-autostart --user       # opt out
sudo exdexex-tui --update-geoip              # locations on the globe (GeoLite2)
exdexex-tui --update                         # install the latest release (.deb)
```

It only starts for interactive SSH logins (bash, sh, zsh, fish); `scp`, `rsync` and `ssh host command` are not affected. If it fails or hangs, the login continues with the normal shell, and after three failures within ten minutes autostart pauses until `exdexex-tui --reset`. To skip it once: `ssh -t host 'EXDEXEX_TUI=0 exec $SHELL -l'`. To block it for everyone, create `/etc/exdexex/tui-disabled`. See `exdexex-tui --help` for all options.

## Useful commands for the nerds

**IMPORTANT NOTE:** the following instructions are meant for running exDEXex from the latest unoptimized, unreleased, development version. If you'd like to get stable software instead, refer to [these](#how-do-i-get-it) instructions. As of today, only Linux is officially tested and supported.

#### Starting from source:
on *nix systems (You'll need the Xcode command line tools on macOS):
- clone the repository
- `npm run install-linux`
- `npm run start`

on Windows:
- start cmd or powershell **as administrator**
- clone the repository
- `npm run install-windows`
- `npm run start`

The interface scripts are bundled into `src/renderer/dist/renderer.js`; `npm run start` builds the bundle first. After changing files in `src/classes`, `src/renderer` or `src/_renderer.js`, rebuild it with `node tools/build-renderer.js`. The window runs without Node.js: it reaches the system only through `src/preload/bridge.js`.

#### Tests
- Unit tests: `npm --prefix src test`
- Integration test of a built app against two SSH servers in Docker (needs Docker and `xvfb-run`):

```sh
tests/integration/setup.sh /tmp/exdexex-it
EXDEXEX_APP=/opt/exDEXex/exdexex EXDEXEX_IT_WORK=/tmp/exdexex-it xvfb-run -a npm run test-integration
tests/integration/teardown.sh
```

#### Building
Note: Due to native modules, you can only build targets for the host OS you are using.

- `npm install` (NOT `install-linux` or `install-windows`)
- `npm run build-linux` or `build-windows` or `build-darwin`

The script will minify the source code, recompile native dependencies and create distributable assets in the `dist` folder.

Linux packages built on a recent distribution only run on systems with the same or a newer glibc. To build packages that run on Ubuntu 22.04+ and Debian 12+, build inside Ubuntu 22.04 with Docker:

```sh
docker run --rm -e HOST_UID=$(id -u) -e HOST_GID=$(id -g) -v "$PWD":/work -w /work ubuntu:22.04 tools/build-linux-in-container.sh x64
```

#### Getting the bleeding edge
If you're interested in running the latest in-development version but don't want to compile source code yourself, you can can get pre-built nightly binaries on [GitHub Actions](https://github.com/JinHo-von-Choi/exdexex/actions): click the latest commits, and download the artifacts bundle for your OS.

## Credits
eDEX-UI's original source code was primarily written by [Squared](https://github.com/GitSquared). exDEXex is built on [xDEX-UI](https://github.com/andreas-hartmann/xdex-ui), maintained by [andreas-hartmann](https://github.com/andreas-hartmann).

[PixelyIon](https://github.com/PixelyIon) helped getting started with Windows compatibility and offered some precious advice for the original project.

[IceWolf](https://soundcloud.com/iamicewolf) composed the sound effects on v2.1.x+ of the original project. He makes really cool stuff, check out his music!

## Thanks
Of course, exDEXex would never have existed without the amazing work of [Seena](https://github.com/seenaburns) on [r/unixporn](https://reddit.com/r/unixporn).

This project uses a bunch of open-source libraries, frameworks and tools, see [the full dependency graph](https://github.com/JinHo-von-Choi/exdexex/network/dependencies).

I want to namely thank the developers behind [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation) and [SmoothieCharts](https://github.com/joewalnes/smoothie).

Huge thanks to [Rob "Arscan" Scanlon](https://github.com/arscan) for making the fantastic [ENCOM Globe](https://github.com/arscan/encom-globe), also inspired by the TRON: Legacy movie, and distributing it freely. His work really puts the icing on the cake.

## Licensing

Licensed under the [GPLv3.0](https://github.com/JinHo-von-Choi/exdexex/blob/master/LICENSE).

The bundled Hangul fonts, based on IBM Plex Sans KR and D2Coding, are licensed under the SIL Open Font License 1.1 (see `src/assets/fonts_hangul`).

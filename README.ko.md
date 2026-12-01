<p align="right"><a href="README.md">English</a> | <strong>한국어</strong></p>

exDEXex는 공상과학 영화 속 컴퓨터처럼 보이는 전체 화면 터미널 에뮬레이터 겸 시스템 모니터입니다. 여러 운영체제에서 동작합니다. 보관 처리된 <a href="https://github.com/GitSquared/edex-ui">eDEX-UI</a> 프로젝트를 갱신한 포크인 <a href="https://github.com/andreas-hartmann/xdex-ui">xDEX-UI</a>를 바탕으로 합니다. 이름은 "엑스덱스엑스"라고 읽습니다.

---

<a href="https://youtu.be/BGeY1rK19zA">
  <img align="right" width="400" alt="YouTube 데모" src="media/youtube-demo-teaser.gif">
</a>

eDEX-UI는 [TRON: 새로운 시작의 영상 효과](https://web.archive.org/web/20170511000410/http://jtnimoy.com/blogs/projects/14881671), 특히 [보드룸 장면](https://gmunk.com/TRON-Board-Room)에서 큰 영향을 받았습니다. 처음 목표는 *"[DEX-UI](https://github.com/seenaburns/dex-ui)에서 « 예술 »을 덜고 « 배포 가능한 소프트웨어 »를 더한 것"*이었고, exDEXex는 그 프로젝트를 이어 갑니다.

미래적인 외관을 지키면서도 실제로 쓸 수 있는 기능을 갖추는 것이 목표입니다. 더 크게는 공상과학 속 사용자 경험을 일상으로 가져오려 합니다.

<br>

너무 진지하게 만든 농담일 수도 있습니다.


---

<p align="center">
  <em>바로 가기: <br><a href="#기능">기능</a> — <a href="#스크린샷">스크린샷</a> — <a href="#질문과-답변">질문과 답변</a> — <strong><a href="#어디서-받나요">내려받기</a></strong> — <a href="#소개된-곳">소개된 곳</a> — <a href="#개발자용-명령">개발자용 명령</a> — <a href="#만든-사람들">만든 사람들</a></em>
</p>

## 기능
- 탭, 화면 분할, 색상, 마우스 이벤트를 지원하는 터미널 에뮬레이터. `curses` 기반 프로그램도 그대로 쓸 수 있습니다.
- SSH 작업 환경: 저장한 호스트, 점프 호스트, SFTP 파일 패널, 포트 포워딩(`-L`, `-R`, `-D`), 명령 스니펫을 씁니다. SSH 창에 포커스가 있으면 시스템 패널이 그 서버의 상태를 보여 줍니다.
- 시스템(CPU, RAM, 스왑, 프로세스)과 네트워크(GeoIP, 활성 연결, 전송 속도)를 실시간으로 보여 줍니다.
- 터치 화면을 지원하고 화면 키보드가 있습니다.
- 터미널의 현재 작업 디렉터리(CWD)를 따라가는 파일 브라우저가 있습니다.
- 테마, 화면 키보드 레이아웃, CSS 주입으로 세세하게 꾸밀 수 있습니다. 자세한 내용은 [위키](https://github.com/andreas-hartmann/xdex-ui/wiki)를 보세요.
- 사운드 디자이너가 만든 효과음을 켜면 할리우드 해커 분위기가 납니다.
- 화면 문구를 영어와 한국어로 볼 수 있습니다.

## 스크린샷
![기본 스크린샷](media/screenshot_default.png)

_eDEX-UI 2.2, 기본 "tron" 테마와 QWERTY 키보드에서 실행한 [neofetch](https://github.com/dylanaraps/neofetch)_

![Blade 스크린샷](media/screenshot_blade.png)

_eDEX-UI 2.2, "blade" 테마에서 [`ranger`](https://github.com/ranger/ranger)로 [exDEXex 설정 디렉터리](https://github.com/andreas-hartmann/xdex-ui/wiki/userData)의 테마를 살펴보는 화면_

![Disrupted 스크린샷](media/screenshot_disrupted.png)

_eDEX-UI 2.2, 실험용 "tron-disrupted" 테마와 사용자가 기여한 DVORAK 키보드에서 실행한 [cmatrix](https://github.com/abishekvashok/cmatrix)_

![Horizon 스크린샷](media/screenshot_horizon.png)

_eDEX-UI 2.2, 사용자 테마 [`horizon-full`](https://github.com/GitSquared/horizon-edex-theme)에서 `nvim`으로 eDEX-UI 소스 코드를 편집하는 화면_

## 질문과 답변
#### 어디서 받나요?
[Releases](https://github.com/JinHo-von-Choi/exdexex/releases) 탭에서 받거나, [패키지 저장소](https://repology.org/project/edex-ui/versions)(Homebrew, AUR 등)에서 설치할 수 있습니다.

공개 배포 파일에는 코드 서명이 없습니다([이유](https://gaby.dev/posts/code-signing)). Linux에서 AppImage 파일을 실행하려면 먼저 `chmod +x`로 실행 권한을 주세요.
#### 문제가 생겼어요!
[Issues](https://github.com/JinHo-von-Choi/exdexex/issues)에서 같은 문제가 이미 보고됐는지 먼저 찾아보세요. 없으면 새 이슈를 올려 주세요. 같은 이슈가 닫혀 있다면 다음 버전에 고쳐질 가능성이 높으니 조금 기다려 주세요.
#### 키보드나 파일 브라우저를 끌 수 있나요?
아직 끌 수는 없지만 숨길 수는 있습니다. `tron-notype` 테마를 보세요.
#### 파일 브라우저에 "추적 실패"라고 나와요 (Windows만 해당)
Linux와 macOS에서는 터미널 탭에서 이동한 위치를 따라가 현재 폴더의 내용을 화면에 보여 줍니다.
Windows에서는 지금 기술적으로 이 추적이 불가능해서, 파일 브라우저가 터미널과 따로 동작하는 모드로 바뀝니다. 그래도 파일과 디렉터리를 둘러볼 수 있고, 파일을 누르면 경로가 터미널에 입력됩니다.

<img width="220" src="https://78.media.tumblr.com/35d4ef4447e0112f776b629bffd99188/tumblr_mk4gf8zvyC1s567uwo1_500.gif" />


## 소개된 곳
- [Linux Uprising Blog](https://www.linuxuprising.com/2018/11/edex-ui-fully-functioning-sci-fi.html)
- [r/unixporn에 올린 글](https://www.reddit.com/r/unixporn/comments/9ysbx7/oc_a_little_project_that_ive_been_working_on/)
- [Korben 기사 (프랑스어)](https://korben.info/une-interface-futuriste-pour-vos-ecrans-tactiles.html)
- [Hacker News](https://news.ycombinator.com/item?id=18509828)
- [원작자를 웃게 한 트윗](https://twitter.com/mikemaccana/status/1065615451940667396)
- [BoingBoing 기사](https://boingboing.net/2018/11/23/simulacrum-sf.html)
- [OReilly 4 short links](https://www.oreilly.com/ideas/four-short-links-23-november-2018)
- [Hackaday](https://hackaday.com/2018/11/23/look-like-a-movie-hacker/)
- [Developpez.com (프랑스어)](https://www.developpez.com/actu/234808/Une-application-de-bureau-ressemble-a-une-interface-d-ordinateur-de-science-fiction-inspiree-des-effets-du-film-TRON-Legacy/)
- [GitHub 블로그 Release Radar 2018년 11월](https://blog.github.com/2018-12-21-release-radar-november-2018/)
- [opensource.com 2019년 생산성 도구](https://opensource.com/article/19/1/productivity-tool-edex-ui)
- [O'Reilly 4 short links (두 번째)](https://www.oreilly.com/radar/four-short-links-7-july-2020/)
- [LinuxLinks](https://www.linuxlinks.com/linux-candy-edex-ui-sci-fi-computer-terminal-emulator-system-monitor/)
- [Linux For Everyone (YouTube)](https://www.youtube.com/watch?v=gbzqCAjm--g)
- [BestOfJS Rising Stars 2020](https://risingstars.js.org/2020/en#edex-ui)
- [The Geek Freaks (YouTube, 독일어)](https://youtu.be/TSjMIeLG0Sk)
- [JSNation Open Source Awards 2021](https://osawards.com/javascript/#nominees) (Fun Side Project of the Year 후보)

## 설정

exDEXex를 처음 실행하면 `$HOME/.config/exDEXex/`에 기본 설정 파일이 만들어집니다.

`settings.json`: 일반 설정
`shortcuts.json`: 키보드 단축키
`hosts.json`: 저장한 SSH 호스트와 그 터널(비밀번호는 들어 있지 않음)
`vault.secrets.enc`: 저장한 SSH 비밀번호와 키 암호. 암호화되어 있습니다([SSH 작업 환경](#ssh-작업-환경) 참고).
`known_hosts`: exDEXex에서 신뢰한 호스트 키. `~/.ssh/known_hosts`는 읽기만 하고 바꾸지 않습니다.
`snippets.json`: 명령 스니펫
`workspace.json`: 탭과 분할 창 배치. 다음 실행 때 그대로 복원합니다.

화면 문구는 영어와 한국어를 지원합니다. `settings.json`의 `language`(설정 편집기에서도 바꿀 수 있음)로 고릅니다. 기본값 `auto`는 시스템 언어를 따르고, `en`이나 `ko`로 직접 정할 수도 있습니다.

문제를 보고하기 전에, 이 디렉터리를 지우고 기본 설정으로 다시 만든 뒤에도 같은 문제가 생기는지 확인해 주세요(지우기 전에 백업하세요).

## SSH 작업 환경

기본 단축키는 아래와 같습니다. `shortcuts.json`에서 바꿀 수 있고, `Ctrl+Shift+K`를 누르면 전체 목록이 나옵니다.

| 단축키 | 동작 |
|-|-|
| `Ctrl+Shift+T` | 포커스가 있는 창의 디렉터리에서 새 탭을 엽니다 |
| `Ctrl+Shift+D` / `Ctrl+Shift+E` | 창을 오른쪽 / 아래로 나눕니다 |
| `Ctrl+Shift+W` | 포커스가 있는 창을 닫습니다 |
| `Ctrl+Shift+N` / `Ctrl+Shift+Z` | 다음 창으로 옮깁니다 / 창 하나를 탭 전체로 키웁니다 |
| `Ctrl+Shift+B` | 탭의 모든 창에 같은 입력을 보냅니다. `production` 태그가 붙은 호스트가 있으면 먼저 확인합니다 |
| `Ctrl+Shift+M` | 화면 배치를 바꿉니다: 전체 HUD, 작업대(화면 키보드 없음), 젠(터미널만) |
| `Ctrl+Shift+O` / `Ctrl+Shift+J` | 저장한 호스트를 검색해 접속합니다 / 호스트 목록을 엽니다 |
| `Ctrl+Shift+R` | 포트 포워딩 창을 엽니다 |
| `Ctrl+Shift+U` | 명령 스니펫을 엽니다 |
| `Ctrl+Shift+G` | 터미널 출력에서 검색합니다 |

**호스트.** 호스트 목록에서 직접 추가하거나 `~/.ssh/config`에서 가져옵니다(`Host`, `HostName`, `Port`, `User`, `IdentityFile`, `ProxyJump`). 로그인은 SSH 에이전트, 키 파일(암호가 있으면 물어봄), 비밀번호로 합니다. 처음 보는 호스트 키는 지문을 보여 주고 신뢰할지 묻습니다. 키가 바뀐 서버는 `yes`를 입력해 확인하기 전까지 접속하지 않습니다.

**저장한 비밀값.** 기억하기로 한 비밀번호와 키 암호는 AES-256-GCM으로 암호화합니다. 그 키는 시스템 키링(Windows, macOS, GNOME Keyring, KWallet)이 보호합니다. 키링이 없는 컴퓨터에서는 실행할 때마다 한 번 마스터 비밀번호를 묻습니다. 호스트 목록의 **볼트 내보내기**와 **볼트 가져오기**로 호스트와 비밀값을 `.exdexvault` 파일에 담아 다른 컴퓨터로 옮길 수 있습니다. 이 파일은 따로 정한 비밀번호로 보호됩니다.

**파일.** SSH 창에 포커스가 있으면 파일 패널이 SFTP로 서버의 파일을 보여 줍니다. 텍스트 파일을 열어 고칠 수 있고, 오른쪽 클릭으로 내려받기, 이름 바꾸기, 권한 바꾸기, 새 폴더, 삭제를 합니다. 패널에 파일을 끌어다 놓으면 올라갑니다. 서버의 셸이 현재 디렉터리를 알려 주면 패널이 셸을 따라 이동합니다. bash라면 서버의 `~/.bashrc`에 다음 줄을 넣으세요.

```sh
PROMPT_COMMAND='printf "\033]7;file://%s%s\033\\" "$HOSTNAME" "$PWD"'
```

**포트 포워딩.** 터널은 호스트마다 저장하고 포트 포워딩 창에서 시작합니다. 로컬(`-L`), 원격(`-R`), SOCKS5(`-D`, 인증 없음)를 지원합니다. 기본으로 `127.0.0.1`에서만 받고, 다른 주소를 쓰려면 경고를 확인해야 합니다. 창을 닫아도 터널은 계속 열려 있습니다.

## 업데이트

exDEXex는 시작할 때 GitHub에 새 릴리스가 있는지 확인하고, 있으면 설치할지 묻습니다. 직접 확인하려면 설정 편집기에서 **업데이트 확인**을 누르세요. **지금 업데이트**를 누르면 시스템에 맞는 설치 파일을 내려받아 릴리스에 공개된 SHA-256 값과 비교한 뒤 설치합니다.

- `.deb` 패키지: 관리자 비밀번호(polkit)를 물은 뒤 패키지를 설치하고 exDEXex를 다시 시작합니다.
- AppImage: AppImage 파일을 새 버전으로 바꾸고 exDEXex를 다시 시작합니다.
- Windows: 설치 프로그램을 실행하고 exDEXex를 종료합니다.
- macOS: 디스크 이미지를 엽니다. exDEXex를 종료한 뒤 새 exDEXex를 응용 프로그램 폴더로 끌어 넣으세요.

SSH로 접속했을 때는 `exdexex-tui --check-update`로 설치된 버전과 최신 릴리스를 비교하고, `exdexex-tui --update`로 최신 `.deb` 패키지를 내려받아 `sudo`로 설치합니다.

## SSH 터미널 인터페이스

Linux `.deb` 패키지에는 `exdexex-tui`도 들어 있습니다. SSH로 서버에 접속했을 때 같은 인터페이스를 문자로 그려 실제 셸을 감싸 줍니다. 디스플레이 서버는 필요 없지만 패키지의 GUI 라이브러리(GTK, X11, ALSA)는 설치되어 있어야 하며, 패키지 의존성이 이를 설치합니다. Ubuntu 22.04 이상, Debian 12 이상에서 동작합니다.

- `exdexex-tui`를 실행하면 현재 터미널에서 시작합니다. 안쪽 셸에서 `exit`를 입력하면 끝납니다.
- `F12`로 메뉴를 엽니다. 셸을 크게 보거나, 글리프(braille, blocks, ASCII)를 바꾸거나, 일반 셸로 돌아갈 수 있습니다.
- `vim`, `less`, `htop` 같은 전체 화면 프로그램은 실행되는 동안 터미널 전체를 씁니다.
- 언어는 SSH 클라이언트가 보내는 로케일(`LC_ALL`, `LC_MESSAGES`, `LANG`)을 따릅니다. 직접 정하려면 `~/.config/exDEXex/tui.json`에 `"language": "ko"` 또는 `"en"`을 넣으세요. 한국어는 UTF-8 로케일이 필요하고, Linux 텍스트 콘솔에서는 영어로 나옵니다.

대화형 SSH 로그인 때 자동으로 시작하게 하려면(기본값은 꺼짐):

```sh
sudo exdexex-tui --enable-autostart          # root를 뺀 모든 사용자
exdexex-tui --enable-autostart --user        # 나만
exdexex-tui --disable-autostart --user       # 나는 끄기
sudo exdexex-tui --update-geoip              # 지구본에 위치 표시 (GeoLite2)
exdexex-tui --update                         # 최신 릴리스 설치 (.deb)
```

대화형 SSH 로그인(bash, sh, zsh, fish)에서만 시작하고, `scp`, `rsync`, `ssh host 명령`에는 영향을 주지 않습니다. 시작에 실패하거나 멈추면 로그인은 일반 셸로 계속되고, 10분 안에 세 번 실패하면 `exdexex-tui --reset`을 실행할 때까지 자동 시작을 멈춥니다. 한 번만 건너뛰려면 `ssh -t host 'EXDEXEX_TUI=0 exec $SHELL -l'`로 접속하세요. 모든 사용자에게 막으려면 `/etc/exdexex/tui-disabled` 파일을 만드세요. 전체 옵션은 `exdexex-tui --help`로 볼 수 있습니다.

## 개발자용 명령

**중요:** 아래 안내는 최적화하지 않은 미출시 개발 버전을 실행하는 방법입니다. 안정 버전을 쓰려면 [이 안내](#어디서-받나요)를 따르세요. 지금은 Linux만 공식적으로 시험하고 지원합니다.

#### 소스에서 실행하기
*nix 시스템(macOS에서는 Xcode 명령줄 도구가 필요합니다):
- 저장소를 클론합니다
- `npm run install-linux`
- `npm run start`

Windows:
- cmd나 PowerShell을 **관리자 권한으로** 엽니다
- 저장소를 클론합니다
- `npm run install-windows`
- `npm run start`

화면 쪽 스크립트는 `src/renderer/dist/renderer.js` 하나로 묶어서 씁니다. `npm run start`는 실행 전에 이 묶음을 만듭니다. `src/classes`, `src/renderer`, `src/_renderer.js`를 고친 뒤에는 `node tools/build-renderer.js`로 다시 만드세요. 앱 창에는 Node.js가 없고, 시스템 기능은 `src/preload/bridge.js`를 거쳐서만 씁니다.

#### 시험
- 단위 시험: `npm --prefix src test`
- 빌드한 앱을 Docker의 SSH 서버 두 대에 붙여 보는 통합 시험(Docker와 `xvfb-run`이 필요합니다):

```sh
tests/integration/setup.sh /tmp/exdexex-it
EXDEXEX_APP=/opt/exDEXex/exdexex EXDEXEX_IT_WORK=/tmp/exdexex-it xvfb-run -a npm run test-integration
tests/integration/teardown.sh
```

#### 빌드하기
참고: 네이티브 모듈 때문에 지금 쓰는 운영체제용으로만 빌드할 수 있습니다.

- `npm install` (`install-linux`나 `install-windows`가 아닙니다)
- `npm run build-linux`, `build-windows`, `build-darwin` 가운데 하나

스크립트가 소스 코드를 압축하고 네이티브 의존성을 다시 컴파일한 뒤 `dist` 폴더에 배포 파일을 만듭니다.

최신 배포판에서 빌드한 Linux 패키지는 glibc 버전이 같거나 더 새로운 시스템에서만 실행됩니다. Ubuntu 22.04 이상과 Debian 12 이상에서 실행되는 패키지를 만들려면 Docker로 Ubuntu 22.04 안에서 빌드하세요.

```sh
docker run --rm -e HOST_UID=$(id -u) -e HOST_GID=$(id -g) -v "$PWD":/work -w /work ubuntu:22.04 tools/build-linux-in-container.sh x64
```

#### 최신 개발 버전 받기
직접 컴파일하지 않고 개발 중인 최신 버전을 쓰고 싶다면 [GitHub Actions](https://github.com/JinHo-von-Choi/exdexex/actions)에서 미리 빌드된 파일을 받을 수 있습니다. 최근 커밋을 눌러 내 운영체제용 아티팩트를 내려받으세요.

## 만든 사람들
eDEX-UI의 원래 소스 코드는 주로 [Squared](https://github.com/GitSquared)가 작성했습니다. exDEXex는 [andreas-hartmann](https://github.com/andreas-hartmann)이 관리하는 [xDEX-UI](https://github.com/andreas-hartmann/xdex-ui)를 바탕으로 합니다.

[PixelyIon](https://github.com/PixelyIon)은 원래 프로젝트의 Windows 호환 작업을 시작하는 데 도움을 주었고 귀한 조언을 해 주었습니다.

[IceWolf](https://soundcloud.com/iamicewolf)는 원래 프로젝트 v2.1.x 이후의 효과음을 만들었습니다. 멋진 음악을 만드니 꼭 들어 보세요!

## 감사의 말
[r/unixporn](https://reddit.com/r/unixporn)에서 [Seena](https://github.com/seenaburns)가 보여 준 멋진 작업이 없었다면 exDEXex는 존재하지 않았을 것입니다.

이 프로젝트는 여러 오픈 소스 라이브러리, 프레임워크, 도구를 씁니다. [전체 의존성 그래프](https://github.com/JinHo-von-Choi/exdexex/network/dependencies)를 보세요.

특히 [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation), [SmoothieCharts](https://github.com/joewalnes/smoothie) 개발자들께 감사드립니다.

TRON: 새로운 시작에서 영감을 받은 멋진 [ENCOM Globe](https://github.com/arscan/encom-globe)를 만들어 자유롭게 배포해 준 [Rob "Arscan" Scanlon](https://github.com/arscan)께 큰 감사를 드립니다. 그의 작업이 화룡점정이 되었습니다.

## 라이선스

[GPLv3.0](https://github.com/JinHo-von-Choi/exdexex/blob/master/LICENSE)으로 배포합니다.

함께 들어 있는 한글 폰트는 IBM Plex Sans KR과 D2Coding을 바탕으로 하며 SIL Open Font License 1.1을 따릅니다(`src/assets/fonts_hangul` 참고).

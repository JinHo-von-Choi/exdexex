<p align="right"><a href="README.md">English</a> | <strong>한국어</strong></p>

<p align="center"><img width="600" alt="exDEXex" src="media/logo.svg"></p>

exDEXex는 SF 영화 속 화면처럼 생긴 전체 화면 터미널 에뮬레이터이자 시스템 모니터입니다. SSH로 접속하는 서버를 다루는 작업 환경도 함께 들어 있습니다. Linux, Windows, macOS에서 실행되고, 이름은 "엑스덱스엑스"라고 읽습니다.

## 역사

이 화면의 시작은 Seena Burns의 [DEX-UI](https://github.com/seenaburns/dex-ui)입니다. 영화 트론: 레거시의 화면을 본떠 만든 디자인 실험이었습니다. 2017년 [Squared](https://github.com/GitSquared)가 이것을 실제로 쓸 수 있는 터미널 프로그램 [eDEX-UI](https://github.com/GitSquared/edex-ui)로 만들었습니다. eDEX-UI가 보관 처리된 뒤에는 [andreas-hartmann](https://github.com/andreas-hartmann)이 [xDEX-UI](https://github.com/andreas-hartmann/xdex-ui)로 이어 갔습니다. exDEXex는 xDEX-UI를 포크해 화면 분할, SSH 작업 환경, 한국어 화면, 앱에서 바로 설치하는 업데이트를 더했고, 확장 기능을 넣었으며, 앱 창이 Node.js에 접근하지 못하게 바꿨습니다.

## 기능

- 탭과 화면 분할을 지원하는 터미널. `vim`, `htop`, `less` 같은 프로그램도 일반 터미널처럼 씁니다.
- CPU, 메모리, 프로세스, 네트워크 사용량 패널과, 연결된 상대의 위치를 보여 주는 지구본
- SSH 작업 환경: 호스트 저장, 점프 호스트, SFTP 파일 패널, 포트 포워딩(`-L`, `-R`, `-D`), 명령 스니펫. SSH 창에 포커스가 있으면 패널이 그 서버의 상태를 보여 줍니다.
- 명령을 하나씩 나눠 보여 주는 터미널: 종료 코드, 걸린 시간, 최근 명령 목록, 명령 하나의 출력만 복사
- 끊긴 SSH 연결을 같은 창에서 다시 잇기. `tmux`나 `zellij` 세션에도 다시 붙습니다.
- 확장: 서명한 공유 목록에서 테마, 키보드, 스니펫, 런북, HUD 위젯을 설치
- 터미널에 이미지 표시(Sixel, iTerm2 방식)
- 셸의 현재 디렉터리를 따라가는 파일 패널
- 화면 키보드와 터치 화면 지원
- 키보드만으로 화면 전체 조작, 스크린리더 모드, 동작 줄이기, 고대비 테마
- 테마 22종, 키보드 배열, 사용자 CSS, 효과음
- 영어와 한국어 화면

## 내려받기

[Releases](https://github.com/JinHo-von-Choi/exdexex/releases)에서 최신 버전을 받습니다.

| 시스템 | 파일 |
|-|-|
| Linux (x64, arm64) | `.deb` 패키지 또는 AppImage. Ubuntu 22.04 이상, Debian 12 이상 |
| Windows (x64) | `exDEXex-Windows-x64.exe` 설치 파일 |
| macOS (x64) | `exDEXex-macOS-x64.dmg` 디스크 이미지 |

파일에 코드 서명이 없어서 Windows와 macOS는 처음 실행할 때 경고를 띄웁니다.

- **macOS**: exDEXex를 응용 프로그램 폴더로 옮기고 한 번 실행합니다. 그다음 시스템 설정 → 개인정보 보호 및 보안에서 아래로 내려 **그래도 열기**를 누릅니다. Apple Silicon에서는 Rosetta 2로 실행됩니다.
- **Windows**: **추가 정보**를 누르고 **실행**을 누릅니다.

AppImage는 실행 권한을 먼저 줘야 합니다: `chmod +x exDEXex-Linux-*.AppImage`

커밋마다 만든 빌드는 [GitHub Actions](https://github.com/JinHo-von-Choi/exdexex/actions)의 각 실행 결과(Artifacts)에서 받을 수 있습니다.

## 설정

설정 파일은 Linux에서 `~/.config/exDEXex/`, Windows에서 `%APPDATA%\exDEXex`, macOS에서 `~/Library/Application Support/exDEXex`에 있고, 처음 실행할 때 만들어집니다.

| 파일 | 내용 |
|-|-|
| `settings.json` | 일반 설정. `Ctrl+Shift+S`로 설정 창을 엽니다. |
| `shortcuts.json` | 키보드 단축키. `Ctrl+Shift+K`로 목록을 봅니다. |
| `hosts.json` | 저장한 SSH 호스트와 터널. 비밀번호는 들어 있지 않습니다. |
| `vault.secrets.enc` | 저장한 SSH 비밀번호와 키 암호. 암호화되어 있습니다. |
| `known_hosts` | exDEXex에서 신뢰한 호스트 키 |
| `snippets.json`, `runbooks.json` | 명령 스니펫과 런북 |
| `extensions/`, `extensions.json` | 설치한 확장 |
| `workspace.json` | 탭과 분할 창 배치. 다음 실행 때 복원합니다. |
| `themes/`, `keyboards/` | 테마와 화면 키보드 배열 |

화면 언어는 `settings.json`의 `language`로 정합니다. 기본값 `auto`는 시스템 언어를 따르고, `en`이나 `ko`로 고정할 수 있습니다.

문제가 생기면 이 폴더를 다른 곳으로 옮기고 다시 실행해, 기본 설정에서도 같은 문제가 생기는지 확인해 주세요.

## SSH 작업 환경

| 단축키 | 동작 |
|-|-|
| `Ctrl+Shift+T` | 포커스가 있는 창의 디렉터리에서 새 탭을 엽니다 |
| `Ctrl+Shift+D` / `Ctrl+Shift+E` | 창을 오른쪽 / 아래로 나눕니다 |
| `Ctrl+Shift+W` | 포커스가 있는 창을 닫습니다 |
| `Ctrl+Shift+N` / `Ctrl+Shift+Z` | 다음 창으로 옮깁니다 / 창 하나를 탭 전체로 키웁니다 |
| `Ctrl+Shift+B` | 탭의 모든 창에 같은 입력을 보냅니다. `production` 태그가 붙은 호스트가 있으면 먼저 확인합니다. |
| `Ctrl+Shift+M` | 화면 배치를 바꿉니다: 전체 HUD, 작업대(화면 키보드 없음), 젠(터미널만) |
| `Ctrl+Shift+O` / `Ctrl+Shift+J` | 저장한 호스트를 검색해 접속합니다 / 호스트 목록을 엽니다 |
| `Ctrl+Shift+R` | 포트 포워딩 창을 엽니다 |
| `Ctrl+Shift+U` / `Ctrl+Shift+Q` | 명령 스니펫 / 런북을 엽니다 |
| `Ctrl+Shift+↑` / `Ctrl+Shift+↓` | 터미널에서 이전 / 다음 명령으로 이동합니다 |
| `Ctrl+Shift+X` | 마지막으로 실패한 명령으로 이동합니다 |
| `Ctrl+Shift+A` | 확장 창을 엽니다 |
| `Ctrl+F6` / `Ctrl+Shift+F6` | 다음 / 이전 영역으로 이동합니다(터미널, 탭, 최근 명령, 파일, 위젯) |
| `Ctrl+Shift+G` | 터미널 출력에서 검색합니다 |

**호스트.** 호스트 목록에서 직접 추가하거나 `~/.ssh/config`에서 가져옵니다(`Host`, `HostName`, `Port`, `User`, `IdentityFile`, `ProxyJump`). 점프 호스트를 여러 개 순서대로 거칠 수 있습니다. 로그인은 SSH 에이전트, 키 파일, 비밀번호로 합니다. 처음 보는 호스트 키는 지문을 보여 주고 신뢰할지 묻습니다. 서버의 키가 바뀌었으면 `yes`를 입력해 새 키를 받아들이기 전까지 접속하지 않습니다. `~/.ssh/known_hosts`는 읽기만 하고 바꾸지 않습니다.

**저장한 비밀값.** 기억하기로 한 비밀번호와 키 암호는 AES-256-GCM으로 암호화합니다. 암호화 키는 시스템 키링(Windows, macOS, GNOME Keyring, KWallet)이 보호합니다. 키링이 없으면 저장한 비밀값이 처음 필요할 때 마스터 비밀번호를 묻습니다. 30분 동안 쓰지 않으면 다시 잠깁니다. 호스트 목록의 **볼트 내보내기**와 **볼트 가져오기**로 호스트와 비밀값을 `.exdexvault` 파일에 담아 다른 컴퓨터로 옮길 수 있습니다. 이 파일은 따로 정한 비밀번호로 보호됩니다.

**파일.** SSH 창에 포커스가 있으면 파일 패널이 SFTP로 서버의 파일을 보여 줍니다. 텍스트 파일을 누르면 편집할 수 있고, 오른쪽 클릭으로 내려받기, 이름 바꾸기, 권한 바꾸기, 삭제를 합니다. 패널에 파일을 끌어다 놓으면 서버로 올라갑니다. 서버에 셸 통합을 설치하면 패널이 셸의 현재 디렉터리를 따라 이동합니다.

**셸 통합.** 이 컴퓨터의 bash(4.4 이상, macOS에 든 bash는 더 오래된 버전), zsh, fish, PowerShell은 실행한 명령을 터미널에 알려 줍니다. 원래 쓰던 시작 파일은 그대로 읽습니다. 끄려면 `"shellIntegration": false`로 둡니다. 서버에는 접속한 뒤 호스트 목록의 **셸 통합** 버튼으로 설치합니다. 바뀌는 파일을 먼저 보여 주고, 같은 곳에서 제거할 수 있습니다. `tmux`나 `zellij` 안에서 실행한 명령은 나눠 보여 주지 않습니다.

**다시 연결.** 연결이 끊기면 창이 그대로 남고 저절로 다시 접속합니다. 로그인에 입력이 필요하면 Enter를 누릅니다. 터널과 파일 패널도 다시 열립니다. 호스트 설정에서 **세션에 붙기**를 켜면 그동안 서버의 프로그램이 계속 돌아갑니다. `"reconnectOnStart": false`로 두면 지난번 SSH 창은 Enter를 누를 때까지 접속하지 않습니다.

**붙여넣기.** 붙여넣은 글에서 제어 문자를 지웁니다. 여러 줄이 바로 실행될 수 있거나, 여러 창으로 가거나, 호스트에 `production` 태그가 있으면 보낼 글을 먼저 보여 줍니다. 프로그램이 출력에 넣은 링크는 실제 주소를 보여 준 뒤 엽니다.

**런북.** 런북은 명령을 단계로 묶은 것입니다. 버튼을 누를 때마다 한 단계씩, 런북을 시작한 창에서만 실행합니다.

**동기화.** 설정의 **동기화**에서 Syncthing이나 클라우드 드라이브 같은 폴더를 고르면, 같은 폴더를 쓰는 컴퓨터끼리 호스트, 스니펫, 런북이 같아집니다. 비밀번호와 키 경로는 공유하지 않습니다. 동기화로 호스트 주소가 바뀌면 로그인하기 전에 묻습니다.

**포트 포워딩.** 터널은 호스트에 저장하고 포트 포워딩 창에서 시작합니다. 로컬(`-L`), 원격(`-R`), SOCKS5(`-D`, 인증 없음)를 지원합니다. 기본으로 `127.0.0.1`에서만 연결을 받고, 다른 주소를 쓰려면 경고를 확인해야 합니다. 창을 닫아도 터널은 계속 열려 있습니다.

## 확장

`Ctrl+Shift+A`로 확장 창을 엽니다. **둘러보기**에는 [공유 목록](https://github.com/JinHo-von-Choi/exdexex-catalog)이 나옵니다. **공유하기**로 내 테마, 스니펫, 런북을 묶음 파일로 만들 수 있습니다.

테마, 키보드, 스니펫, 런북에는 코드가 없습니다. 위젯에는 코드가 있지만 위젯마다 별도 프로세스에서 돌고, 허락한 것만 볼 수 있으며, 네트워크를 쓰지 못합니다. 공유 목록은 서명되어 있고, 해로운 것으로 밝혀진 묶음은 꺼집니다. 확장 없이 실행하려면 `--disable-extensions`로 시작합니다.

팀은 비공개 저장소를 복제한 폴더처럼 자기 폴더로 묶음을 나눌 수 있습니다. 설정에 `teamFolder`와 `teamKey`를 넣습니다. 묶음, 위젯, 팀 폴더를 만드는 방법은 [docs/extensions.md](docs/extensions.md)(영어)에 있습니다.

## 업데이트

exDEXex는 시작할 때 새 릴리스를 확인하고 설치를 제안합니다. 설정 창의 **업데이트 확인**으로 직접 확인할 수도 있습니다. 지금보다 새 버전이고, 파일 목록의 서명이 맞고, 내려받은 파일이 그 목록과 같을 때만 설치합니다.

- `.deb`: 관리자 비밀번호를 물은 뒤 패키지를 설치하고 다시 시작합니다.
- AppImage: AppImage 파일을 새 버전으로 바꾸고 다시 시작합니다.
- Windows: 설치 프로그램을 실행합니다.
- macOS: 디스크 이미지를 엽니다. 새 버전을 응용 프로그램 폴더로 끌어 넣으세요.

## SSH용 터미널 인터페이스

Linux `.deb` 패키지에는 `exdexex-tui`도 들어 있습니다. 같은 화면을 문자로 그려 셸을 감싸는 프로그램으로, SSH로 들어가는 서버에서 쓰라고 만들었고 디스플레이 서버가 필요 없습니다.

- `exdexex-tui`로 지금 터미널에서 시작하고, `exit`로 끝냅니다.
- `F12`를 누르면 메뉴가 열립니다. 셸 크게 보기, 문자 모양 바꾸기, 일반 셸로 돌아가기를 고를 수 있습니다.
- 전체 화면 프로그램은 실행되는 동안 터미널 전체를 씁니다.
- 화면 언어는 SSH 클라이언트가 보낸 로케일(`LC_ALL`, `LC_MESSAGES`, `LANG`)을 따릅니다. `~/.config/exDEXex/tui.json`에 `"language": "ko"`나 `"en"`을 넣으면 그 값을 씁니다.

SSH로 로그인할 때 자동으로 띄우는 기능은 기본으로 꺼져 있습니다.

```sh
sudo exdexex-tui --enable-autostart          # root를 뺀 모든 사용자
exdexex-tui --enable-autostart --user        # 나만
exdexex-tui --disable-autostart --user       # 나만 끄기
sudo exdexex-tui --update-geoip              # 지구본 위치 정보(GeoLite2)
exdexex-tui --update                         # 최신 .deb 릴리스 설치
```

자동 시작은 bash, sh, zsh, fish의 대화형 로그인에서만 동작하고, `scp`, `rsync`, `ssh 호스트 명령`에는 영향이 없습니다. 실행에 실패하면 로그인은 일반 셸로 이어지고, 10분 안에 세 번 실패하면 `exdexex-tui --reset`을 실행할 때까지 쉽니다. 한 번만 건너뛰려면 `ssh -t 호스트 'EXDEXEX_TUI=0 exec $SHELL -l'`로 접속하세요. 모든 사용자에게 끄려면 `/etc/exdexex/tui-disabled` 파일을 만드세요. exDEXex 창에서 SSH로 접속한 경우에는 자동으로 뜨지 않습니다. 전체 옵션은 `exdexex-tui --help`로 봅니다.

## 개발

Linux나 macOS에서 소스로 실행합니다(macOS는 Xcode 명령줄 도구가 필요합니다).

```sh
npm run install-linux
npm run start
```

Windows에서는 관리자 권한으로 연 터미널에서 `npm run install-windows`와 `npm run start`를 실행합니다.

화면 쪽 스크립트는 `src/renderer/dist/renderer.js` 하나로 묶어서 쓰고, `npm run start`가 실행 전에 이 묶음을 만듭니다. 묶음만 다시 만들 때는 `node tools/build-renderer.js`를 실행합니다. 앱 창은 Node.js에 접근할 수 없고, `src/preload/bridge.js`를 거쳐서만 시스템 기능을 씁니다. 메인 프로세스는 모든 요청을 검사합니다.

시험:

```sh
npm --prefix src test                                   # 단위 시험
tests/integration/setup.sh /tmp/exdexex-it              # Docker로 SSH 서버 두 대 실행
EXDEXEX_APP=/opt/exDEXex/exdexex EXDEXEX_IT_WORK=/tmp/exdexex-it \
    xvfb-run -a npm run test-integration                # 설치된 앱을 조작해 확인
tests/integration/teardown.sh
node tools/latency.js                                   # 터미널 입력 지연 측정
```

배포용 빌드는 통합 시험이 쓰는 기능을 꺼 둡니다. 설치한 패키지를 시험하려면 그 복사본에서 먼저 켜세요: `sudo node_modules/.bin/electron-fuses write --app /opt/exDEXex/exdexex EnableNodeCliInspectArguments=on`

패키지는 `npm install` 뒤에 `npm run build-linux`, `build-windows`, `build-darwin` 가운데 하나로 만듭니다. 네이티브 모듈 때문에 지금 쓰는 운영체제용으로만 빌드할 수 있고, 결과는 `dist/`에 생깁니다. Ubuntu 22.04 이상에서 실행되는 Linux 패키지는 Ubuntu 22.04 안에서 빌드합니다.

```sh
docker run --rm -e HOST_UID=$(id -u) -e HOST_GID=$(id -g) -v "$PWD":/work -w /work ubuntu:22.04 tools/build-linux-in-container.sh x64
```

## 만든 사람들

- [Seena Burns](https://github.com/seenaburns): DEX-UI, 원래 디자인
- [Squared](https://github.com/GitSquared): eDEX-UI
- [andreas-hartmann](https://github.com/andreas-hartmann): xDEX-UI
- [IceWolf](https://soundcloud.com/iamicewolf): 효과음
- [PixelyIon](https://github.com/PixelyIon): eDEX-UI 초기 Windows 지원
- [Rob Scanlon](https://github.com/arscan): [ENCOM Globe](https://github.com/arscan/encom-globe)
- 라이브러리: [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation), [SmoothieCharts](https://github.com/joewalnes/smoothie), [ssh2](https://github.com/mscdex/ssh2) 외 [전체 목록](https://github.com/JinHo-von-Choi/exdexex/network/dependencies)

## 라이선스

[GPL-3.0](LICENSE). 함께 들어 있는 한글 글꼴은 나눔스퀘어 네오와 D2Coding을 바탕으로 하며 SIL Open Font License 1.1을 따릅니다(`src/assets/fonts_hangul` 참고).

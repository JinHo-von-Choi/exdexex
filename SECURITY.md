# Security

Fixes go into the latest release. Please update before you report a problem.

## Report a vulnerability

Use [Report a vulnerability](https://github.com/JinHo-von-Choi/exdexex/security/advisories/new) on GitHub. The report stays private until a fix is released. Do not open a public issue.

Please include:

- the exDEXex version and how it was installed
- your operating system
- the steps that show the problem, and what an attacker gains

## What exDEXex protects

- The window has no Node.js access. It reaches the system only through the calls in `src/preload/bridge.js`, and the main process checks that each call comes from the app's own page.
- Saved SSH passwords and key passphrases are encrypted with AES-256-GCM and never sent to the window.
- Pasted text has its control characters removed. Several lines are shown for confirmation when they could run at once or on several servers.
- Extensions are checked when they are installed and at every start. Widgets run in processes of their own, without network access, and see only what the user allowed. The catalog is signed, and harmful packages can be withdrawn.
- The window makes no network requests of its own.
- Updates are installed only when the release list has a valid Ed25519 signature, the version is newer, and the file matches its SHA-256 in that list.

## Known limits

- The installers for Windows and macOS are not code-signed.
- On Linux the app keeps Electron's `RunAsNode` switch on, because `exdexex-tui` runs with it. Someone who can already run programs as you could use the app file to run Node.js code. A separate Node.js for `exdexex-tui` would add about 30 MB to the package and 127 MB on disk for the same access.
- The ASAR integrity check (Windows, macOS) covers `app.asar`. It does not cover the native terminal module, which is stored next to it.
- The update signature shows that the maintainer published the files. It cannot detect a build machine that was tampered with.

# Making extensions

An extension is one file, `name.exdexext`: a zip archive with `exdexex-extension.json` and the files it names. It can contain themes, keyboard layouts, snippets, runbooks and HUD widgets.

The quickest way to make one is **Share** in the extensions window (`Ctrl+Shift+A`). This page explains the format for everything else.

## Package

```json
{
  "id": "com.example.night-shift",
  "name": "Night shift",
  "version": "1.0.0",
  "publisher": "Example",
  "description": "A dark theme and the commands I use on call.",
  "license": "MIT",
  "engines": { "exdexex": ">=0.10.0" },
  "contributes": {
    "themes": [{ "name": "Night", "file": "themes/night.json" }],
    "fonts": ["fonts/my_font.woff2"],
    "keyboards": [{ "name": "My layout", "file": "keyboards/my.json" }],
    "snippets": ["snippets.json"],
    "runbooks": ["runbooks/restart.json"],
    "widgets": []
  }
}
```

Every part of `contributes` is optional, but there has to be at least one. `node tools/pack-extension.js <folder>` packs a folder and says what is wrong with it.

Rules for all packages:

- At most 200 files and 20 MB unpacked. File names use letters, digits, spaces, `.`, `-` and `_`.
- Files may be `.json`, `.woff2`, `.png`, `.jpg`, `.webp`, `.md`, `.txt` and `LICENSE`. Code is allowed only in the `widgets/` folder of packages with widgets.
- The same id always has the same publisher.

**Themes** have the format of the files in `src/assets/themes`, without `injectCSS`. A font named in a theme is either built in or a file of the package: `My Font` is `fonts/my_font.woff2`.

**Keyboards** have the format of the files in `src/assets/kb_layouts`. Each key sends one key press.

**Snippets** are a list: `[{ "name": "Disk space", "command": "df -h", "tags": ["disk"] }]`. They are typed but never run by themselves, and shown in full before their first use.

**Runbooks** are one file each:

```json
{
  "name": "Restart a service",
  "description": "Restarts a service and looks at its log.",
  "tags": ["production"],
  "inputs": [{ "name": "service", "label": "Service name" }],
  "steps": [
    { "description": "Look at the state", "command": "systemctl status {{service}}" },
    { "description": "Restart", "command": "sudo systemctl restart {{service}}" }
  ]
}
```

With `tags`, exDEXex warns when the runbook is started on a host without one of them.

## Widgets

A widget is a web page that takes the place of a HUD panel.

```json
"widgets": [
  { "id": "load", "name": "Server load", "entry": "widgets/load.html", "permissions": ["hud.cpu", "session.info"] }
]
```

```html
<!doctype html>
<meta charset="utf-8">
<script src="/exdexex-widget.js"></script>
<p id="cpu"></p>
<script src="load.js"></script>
```

```js
exdexex.on("hud.cpu", cpu => {
    document.getElementById("cpu").textContent = `${cpu.load.toFixed(0)}%`;
});
```

The page has to load `/exdexex-widget.js` first. Scripts must be files of the package: scripts inside the HTML do not run. Complete examples are in [examples/widgets](../examples/widgets).

| Permission | `exdexex.on(name, value => ...)` |
|-|-|
| `hud.cpu` | `{ load, cores }` in percent, every second |
| `hud.memory` | `{ total, active, available, swapTotal, swapUsed }` in bytes, every second |
| `hud.network` | `{ received, sent, receivedPerSecond, sentPerSecond }` in bytes, every second |
| `hud.processes` | the 10 busiest programs: `{ name, cpu, memory }`, every three seconds |
| `session.info` | `{ kind, label, tags }` of the focused pane; `kind` is `"local"` or `"ssh"`. The label is empty when it is the address of the server. |
| `commands.recent` | the last 50 commands of the focused pane: `{ command, exit, started, duration }` |
| `notify` | allows `exdexex.notify("text")`, at most once in five seconds |

Values are about the computer or server of the focused pane. Server values need Linux on the server.

Without a permission: `exdexex.on("ready", ...)`, `exdexex.on("theme", ...)`, `exdexex.language` and the CSS variables `--color`, `--color-faint` and `--background`.

A widget has no network, no storage, no access to files, the shell, the clipboard or other pages. It is stopped when it does not answer for five seconds or uses more than 300 MB.

To try a widget you are making, set `developerExtensions` to `true` in the settings, install the package from its file, and choose a place for it under **Installed**.

## Offering a package to the catalog

Open a pull request in [exdexex-catalog](https://github.com/JinHo-von-Choi/exdexex-catalog) that adds the `.exdexext` file to `packages/`. Widgets are read before they are accepted.

## Team folder

A team can keep packages in a folder of its own, for example a clone of a private repository.

1. Make a key pair. Keep `team-key.pem` private.

   ```sh
   openssl genpkey -algorithm ed25519 -out team-key.pem
   openssl pkey -in team-key.pem -pubout -outform DER | base64
   ```

2. Put the `.exdexext` files into the folder and sign it. Repeat this after every change.

   ```sh
   node tools/build-catalog.js <folder> team-key.pem
   ```

3. Everyone in the team sets `teamFolder` to the folder and `teamKey` to the public key of step 1 in the settings.

To withdraw a package: `node tools/build-catalog.js <folder> team-key.pem --revoke com.example.bad="reason"`.

# Contributing

Bug reports, translations, themes and code are welcome.

## Report a bug

Open an [issue](https://github.com/JinHo-von-Choi/exdexex/issues). Report security problems as described in [SECURITY.md](SECURITY.md).

## Change the code

1. Follow [Development](README.md#development) in the README to run exDEXex from source.
2. Keep the change small and about one thing.
3. Run the unit tests: `npm --prefix src test`.
4. For changes to SSH, transfers, tunnels or the terminal, run the integration test described in the README too.
5. Open a pull request that says what changes for the user and how to see it.

All text shown to users goes into `src/i18n/en.json` and `src/i18n/ko.json`. Both files need the same keys.

## Rules for the window

- The window has no Node.js. New system access needs a call in `src/preload/bridge.js` and a check in the main process.
- Do not put text from files, servers or other programs into `innerHTML`. Use `textContent`.
- Do not add inline scripts or event handler attributes. The Content Security Policy blocks them.

By contributing you agree that your work is published under the [GPL-3.0](LICENSE).

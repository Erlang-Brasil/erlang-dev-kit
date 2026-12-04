# Erlang Dev Kit

A Visual Studio Code extension for Erlang. Install it, open a `rebar3` project, and you get
completion, build tasks, debugging, a test runner and a live Observer, without installing or
configuring anything by hand.

<img width="1833" height="980" alt="image" src="https://github.com/user-attachments/assets/dc8ebcaa-350d-4469-a3e6-e366afee9684" />

## Features

- **Doctor**: checks whether Erlang/OTP, rebar3 and the ELP language server are available, offers
  to install what's missing, and shows the result in the sidebar and the status bar.
- **New Project**: scaffolds an OTP Application, OTP Library, Escript or Umbrella/Release project
  from the sidebar, using rebar3's own templates. Each new project gets a starter EUnit test too,
  so the Testing view has something to run right away.
- **Build & Run**: `Ctrl+Shift+B` runs rebar3 tasks (`compile`, `eunit`, `ct`, `dialyzer`,
  `release`), with errors and warnings reported in the Problems panel. The **Shell** button opens
  an integrated `rebar3 shell`, and **Release** builds and starts a release's console.
- **Umbrella projects**: for multi-app projects, pick which application(s) to target (or all of
  them) and which rebar3 profile to use (`dev`, `hml`, `prd`, or a custom one). Both Compile and
  Shell use that choice.
- **Debugging**: press `F5` on a project with no `launch.json` and it generates one and starts
  [edb](https://github.com/WhatsApp/edb), WhatsApp's Erlang debugger. Breakpoints, step in/over/out
  and variable inspection work as expected. Requires Erlang/OTP 28 or later.
- **Testing**: EUnit and Common Test modules show up in VS Code's Test Explorer, with run, debug
  and coverage actions per test, per suite or for the whole project.
- **Dependencies**: a sidebar panel to search Hex.pm and add or remove packages from
  `rebar.config`, keeping the file's existing formatting and comments intact.
- **Observer**: connect to a running node (by name and cookie) to see a live snapshot of its
  system info, process table, ports, ETS tables, application supervision trees and `dbg` traces.
- **Language features**: go to definition, find references, hover, completion, rename, code
  actions and live diagnostics, powered by
  [ELP](https://github.com/WhatsApp/erlang-language-platform). The extension downloads and manages
  the right ELP build for your Erlang/OTP version on its own.
- **Format on save** for `.erl`/`.hrl` files, if you have a standalone
  [erlfmt](https://github.com/WhatsApp/erlfmt) executable available (see Configuration below;
  erlfmt doesn't ship prebuilt binaries, so this is opt-in).

## Requirements

- [Erlang/OTP](https://www.erlang.org/) on your `PATH` (or installed via `asdf`/`mise`). The
  language server currently has builds for OTP 27, 28 and 29. Debugging needs OTP 28 or later.
- [rebar3](https://rebar3.org/) on your `PATH`.

Open the **Erlang** panel in the Activity Bar and click **Run Doctor** at any time to check your
setup.

## Installation

This extension isn't on the VS Code Marketplace yet. Install it from a release instead:

1. Download the latest `erlang-dev-kit-*.vsix` file from the
   [Releases page](https://github.com/Areias-Technology/erlang-dev-kit/releases).
2. In VS Code, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`), run
   **Extensions: Install from VSIX...**, and pick the downloaded file.

   Or from a terminal:

   ```bash
   code --install-extension erlang-dev-kit-0.0.1.vsix
   ```

### Building from source

```bash
git clone https://github.com/Areias-Technology/erlang-dev-kit.git
cd erlang-dev-kit
npm ci
npm run build
npx vsce package
code --install-extension erlang-dev-kit-*.vsix
```

## Quick start

1. Open the **Erlang** panel in the Activity Bar.
2. Click **New Project...**, pick a template, name your project and choose a folder.
3. Click **Compile** or **Shell** in the panel, or press `Ctrl+Shift+B` to build. Press `F5` to
   debug, or open the Testing view to run the starter test.

## Configuration

All settings live under `erlangDevKit.toolchain.*` and are optional. The extension auto-detects
everything by default; set these only to override detection or point at a non-standard location.

| Setting | Description |
| --- | --- |
| `erlangDevKit.toolchain.erlPath` | Path to the `erl` executable. |
| `erlangDevKit.toolchain.rebar3Path` | Path to the `rebar3` executable. |
| `erlangDevKit.toolchain.elpPath` | Path to the `elp` executable. Leave empty to let the extension manage it. |
| `erlangDevKit.toolchain.erlfmtPath` | Path to a standalone `erlfmt` executable, for format-on-save. |
| `erlangDevKit.toolchain.edbPath` | Path to the `edb` executable. Leave empty to let the extension manage it. |

## Known limitations

This project is under active development. A few things aren't there yet:

- No Marketplace listing. Install from a `.vsix` release for now.
- No dedicated Dialyzer panel. The `dialyzer` build task works and reports to Problems, but PLT
  management is whatever rebar3 already does on its own.
- No automatic editing of `rebar.config` beyond dependencies (for example, registering a new
  umbrella app in a release). `rebar.config` is Erlang source, not something this extension will
  regex, so you'll be prompted to edit it by hand when needed.
- The Observer only supports shortname nodes (`name@host`, not `name@fully.qualified.host`).

## Contributing

Issues and pull requests are welcome :)

## License

[MIT](LICENSE)

# Tokscale for Herdr

A Cursor and Codex quota panel for tracking AI usage in Herdr.

![Tokscale for Herdr](preview.png)

## What you see

The panel shows the “AI Quotas” title, refresh status, and a refresh button. In full mode, cards show providers, plan, account when available, remaining quotas, bars, reset times, and pace information. Codex may also show reset credits and a weekly-capacity index. Compact mode shows condensed rows. When the sidebar is narrower than 160 px, the panel uses a narrow layout.

## How it behaves

The panel fetches data on startup and every minute while an agent is `working`. When no agent is working, it refreshes every five minutes. The refresh button fetches data immediately. It checks the version in its public GitHub repository at most once every 24 hours while the Herdr window is visible. When the published version is newer than the local `version.json`, the panel offers Update and Later; Update replaces the files in `mods/tokscale`, and Later hides that version for seven days. The update icon can check immediately. Local source edits without a version bump do not trigger an update. When data is available and the sidebar is expanded, double-clicking the title switches between full and compact modes and adjusts the block height. Tooltips show details and projections. Quota colors follow the theme, with alerts for low balances and upcoming resets. The selected mode and update-check state are saved in `localStorage`. The list scrolls when it does not fit.

## Built from

The `tokscale` mod contains `main.js`, `quota.js`, `rows.js`, `status.js`, `update.js`, `version.json`, and `mod.json`. It uses `place: none`. Add a block with `content: { "mod": "tokscale" }` to a column in a personal layout. Unless the user specifies another location, recommend the left sidebar below Agents. The mod uses Herdr's `agents`, `layout`, `settings`, `theme`, `run`, `exec`, `appHome`, `readTextFile`, and `writeTextFile` APIs. It runs `tokscale usage --json` locally with a 45-second timeout. The update helper compares the local `version.json` with the version in `janjusti/herdr-tokscale`; it downloads the files from the pinned commit and replaces them only after the user chooses Update. Bump `version.json` for each published code update. It finds its block in the layout and adjusts its height with `layout.resize`. Tokscale may access local credentials and query provider APIs.

## Watch out

Tokscale must be installed and authenticated separately. Its output must be a JSON list containing `cursor` and/or `codex` providers with the fields expected by the mod. The account name or email may appear in the interface and command output. Installing an update replaces the managed files in `mods/tokscale`; local edits to those files are overwritten. A changed source must have a higher `version.json` version to be offered as an update. Update checks require the public `janjusti/herdr-tokscale` repository and internet access. Narrow mode uses the width of the `sidebar` node. Automatic resizing assumes the block is in a column whose size controls its height. Projections are estimates based on returned reset times and percentages. Publication previews must not contain real account details.

## Done when

- `herdr-app check mods/tokscale` passes.
- With the CLI available and sessions configured, the panel shows the returned Cursor and/or Codex quotas.
- The refresh button reloads the data, and query failures appear in the interface.
- The updater identifies a changed published mod, installs the pinned commit on request, and defers a declined update for seven days.
- The title switches modes in a compatible layout block, and the narrow rail appears when the sidebar is narrow.
- The package includes a `preview.png` without personal data and verified Tokscale installation instructions.

# Tokscale for Herdr

A Cursor and Codex quota panel for tracking AI usage in Herdr.

![Tokscale for Herdr](preview.png)

## What you see

The panel shows the “AI Quotas” title, refresh status, and a refresh button. In full mode, cards show providers, plan, account when available, remaining quotas, bars, reset times, and pace information. Codex may also show reset credits and a weekly-capacity index. A provider status marker warns about an active incident; hovering it shows the incident details. A `?` marker means that provider's status feed is unavailable. Compact mode shows condensed rows. When the sidebar is narrower than 160 px, the panel uses a narrow layout.

## How it behaves

The panel fetches quota data on startup and every minute while an agent is `working`. When no agent is working, it refreshes every five minutes. The refresh button fetches data immediately. While the Herdr window is visible, it polls the OpenAI and xAI status feeds on a five-minute success interval; retries back off after failures. Active incidents appear beside the affected provider, with details on hover, and an unavailable feed appears as `?`. The settings button offers Ask before installing (default) or Install automatically, plus Check now. It checks the version in its public GitHub repository at most once every 24 hours while the Herdr window is visible. When the published version is newer than the local `version.json`, manual mode offers Update and Later; automatic mode installs after a successful check. Update replaces the files in `mods/tokscale`, and Later hides that version for seven days. Local source edits without a version bump do not trigger an update. When data is available and the sidebar is expanded, double-clicking the title switches between full and compact modes and adjusts the block height. Tooltips show details and projections. Quota colors follow the theme, with alerts for low balances and upcoming resets. Panel and update preferences use a structured Tokscale settings value in Herdr shared state; update-check status is stored separately. The list scrolls when it does not fit.

## Built from

The package contains `main.js`, `quota.js`, `rows.js`, `settings.js`, `status.js`, `update.js`, `version.json`, and `mod.json` at `mods/tokscale`. In this Herdr configuration, the editable source lives at `mods/custom-tokscale`; `package.json` maps that source to the published package path and checks the custom-named mod. The main view and updater recognize either mod name from the active layout. The mod uses `place: none`. Add a block with `content: { "mod": "tokscale" }` to a column in a personal layout. Unless the user specifies another location, recommend the left sidebar below Agents. The mod uses Herdr's `agents`, `checking`, `closeOverlay`, `exec`, `layout`, `openOverlay`, `props`, `run`, `settings`, `theme`, `window`, `appHome`, `readTextFile`, `writeTextFile`, `shared`, and `setShared` APIs. It runs `tokscale usage --json` locally with a 45-second timeout. It also fetches the OpenAI and xAI status feeds while the window is visible, and checks/downloads updates from GitHub; these requests do not include Tokscale usage output or account details. Tokscale itself may access local credentials and query provider APIs. The settings helper stores user preferences in a schema-versioned object while the update helper keeps its check and installation state separately. The updater compares the local `version.json` with the version in `janjusti/herdr-tokscale`; it downloads files from a pinned commit and installs them according to the selected update mode. Bump `version.json` for each published code update. It finds its block in the layout and adjusts its height with `layout.resize`.

Add the block to a personal layout. If starting from a shipped layout, duplicate it first and add the block to the copy.

## Watch out

Tokscale must be installed and authenticated separately. Its output must be a JSON list containing `cursor` and/or `codex` providers with the fields expected by the mod. The account name or email may appear in the interface and command output. Installing an update replaces managed files in the mod's local folder (`mods/custom-tokscale` here, `mods/tokscale` in the published package); local edits to those files are overwritten. A changed source must have a higher `version.json` version to be offered as an update. Update checks require the public `janjusti/herdr-tokscale` repository and internet access. Narrow mode uses the width of the `sidebar` node. Automatic resizing assumes the block is in a column whose size controls its height. Projections are estimates based on returned reset times and percentages. Publication previews must not contain real account details.

## Done when

- `herdr-app check mods/custom-tokscale` passes in this source repository.
- With the CLI available and sessions configured, the panel shows the returned Cursor and/or Codex quotas.
- The refresh button reloads the data, and query failures appear in the interface.
- The updater identifies a changed published mod, installs the pinned commit on request, and defers a declined update for seven days.
- Settings switches between confirmation and automatic installation, and Check now works from the settings dialog.
- The title switches modes in a compatible layout block, and the narrow rail appears when the sidebar is narrow.
- The package includes a `preview.png` without personal data and verified Tokscale installation instructions.

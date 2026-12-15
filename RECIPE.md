# Tokscale for Herdr

A Herdr panel shows quota data Tokscale returns for Cursor, Codex, Antigravity, and other configured providers. Each provider card can be expanded or collapsed, and settings can limit the panel to providers with an agent open in Herdr.

![Tokscale for Herdr](preview.png)

## What you see

The panel header shows **AI Quotas**, refresh status, a settings button, and a refresh button. Below it, one card appears for each provider returned by Tokscale, such as Cursor, Codex, or Antigravity. Expanded cards show the provider name, plan and account details when present, quota labels, remaining percentages, progress bars, reset times, and pace information. Codex may also show reset credits and a weekly-capacity index. Antigravity cards show the quota windows Tokscale reports; model groups such as Gemini Models are identified with the relevant quota rows.

Each card can be collapsed independently. A collapsed card keeps the provider name and a compact quota summary in its header, placing the summary on a second line if the card is too narrow. The expanded card contains the additional plan and quota details. Compact mode condenses the panel to provider rows. When the sidebar is narrower than 160 px, the panel uses a narrow layout.

## How it behaves

The panel fetches quota data on startup and every minute while an agent is working. When no agent is working, it refreshes every five minutes. The refresh button fetches data immediately. Antigravity's cache is managed by Tokscale: keep the Antigravity-enabled editor open, run `tokscale antigravity sync` in a terminal, then refresh this panel.

Click anywhere on a collapsed card to expand it. Double-click an expanded card's header to collapse it; its caret button toggles the card with one click. Double-click the **AI Quotas** title to switch between full and compact modes when the sidebar is expanded. Tooltips show quota details and projections.

The settings button offers **All providers** (the default) and **Only providers with an open agent**. Agent mode shows only returned quota providers matching an agent open in Herdr. The settings also offer **Ask before installing** (default) or **Install automatically**, plus **Check now**. The panel checks its public GitHub repository at most once every 24 hours while the Herdr window is visible. When the published version is newer than local `version.json`, manual mode offers **Update** and **Later**; automatic mode installs after a successful check. Update replaces the files in `mods/tokscale`, and Later hides that version for seven days. Local source edits without a version bump do not trigger an update.

While the window is visible, the panel polls OpenAI's status feed for Codex CLI, xAI's status feed for Grok Build and Cursor CLI, and Google Cloud's public incident feed for Google Antigravity every five minutes after a successful request. Active incidents appear beside the affected provider, with details on hover; an unavailable feed appears as `?`. Quota colors follow the theme, with alerts for low balances and upcoming resets. The provider list scrolls when it does not fit.

## Built from

The package contains `main.js`, `quota.js`, `rows.js`, `settings.js`, `status.js`, `update.js`, `version.json`, and `mod.json` at `mods/tokscale`. In this Herdr configuration, the editable source lives at `mods/custom-tokscale`; `package.json` maps that source to the published package path and checks the custom-named mod. The main view and updater recognize either mod name from the active layout. The mod uses `place: none`. Add a block with `content: { "mod": "tokscale" }` to a column in a personal layout; unless the user specifies another location, recommend the left sidebar below Agents.

The view uses Herdr's `agents`, `checking`, `closeOverlay`, `exec`, `layout`, `openOverlay`, `props`, `run`, `settings`, `theme`, and `window` APIs. It runs `tokscale usage --json` locally with a 45-second timeout; Tokscale supplies the provider data and account metadata. For Antigravity, Tokscale must first sync its local cache with `tokscale antigravity sync`; the mod does not run this command. The view also fetches public OpenAI, xAI, and Google Cloud status feeds while the window is visible, and checks/downloads updates from GitHub. These requests do not include Tokscale usage output or account details. The settings helper stores user preferences in a schema-versioned object while the update helper keeps its check and installation state separately. The updater compares local `version.json` with `janjusti/herdr-tokscale`, downloads files from a pinned commit, and installs them according to the selected update mode. Bump `version.json` for each published code update. The view finds its block in the layout and adjusts its height with `layout.resize`.

## Watch out

Tokscale must be installed and authenticated separately. `tokscale usage --json` must return a JSON list; Antigravity quotas appear after Tokscale has synced them. The output may include an account name or email, so publication previews use sample account details and quota values. Update checks require the public `janjusti/herdr-tokscale` repository and internet access. Installing an update replaces managed files in the mod's local folder (`mods/custom-tokscale` here, `mods/tokscale` in the published package); local edits to those files are overwritten. A changed source must have a higher `version.json` version to be offered as an update. Narrow mode uses the width of the `sidebar` node. Automatic resizing assumes the block is in a column whose size controls its height. Projections are estimates based on returned reset times and percentages.

## Done when

- `herdr-app check mods/custom-tokscale` passes in this source repository.
- With Tokscale installed and sessions configured, the panel shows every provider returned by `tokscale usage --json`, including Antigravity after its cache is synced.
- The settings switch between all returned providers and providers matching agents open in Herdr.
- Each card can be collapsed and expanded with the documented clicks; the refresh button reloads data and query failures appear in the interface.
- The updater identifies a newer published mod, installs its pinned commit on request, and defers a declined update for seven days.
- Settings switch between confirmation and automatic installation, and **Check now** works from the settings dialog.
- The title switches modes in a compatible layout block, and the narrow rail appears when the sidebar is narrow.
- The package includes a preview with no personal data and verified Tokscale installation instructions.

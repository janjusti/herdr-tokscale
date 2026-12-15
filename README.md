# Tokscale for Herdr

A Herdr panel for viewing the Cursor, Codex, Antigravity, and other provider quotas returned by Tokscale.

![Tokscale for Herdr](preview.png)

## Requirements

- Herdr with mod support.
- The `tokscale` CLI installed and available in Herdr's environment, with provider sessions configured. `tokscale usage --json` must return a JSON list.
- For Antigravity quotas, keep the Antigravity-enabled editor open and run `tokscale antigravity sync`; then refresh the panel. See Tokscale's [Antigravity setup](https://github.com/junhoyeo/tokscale#antigravity).

Follow Tokscale's [official installation instructions](https://github.com/junhoyeo/tokscale#installation) and [quota setup guide](https://github.com/junhoyeo/tokscale#subscription-usage). For Cursor, sign in to the desktop app or configure a session with `tokscale cursor login`. For Codex, sign in with the Codex CLI or follow Tokscale's instructions to import the account.

## Install in Herdr

Ask your Herdr agent: `Read ~/.config/herdr-app/AGENTS.md, then add this mod from https://github.com/janjusti/herdr-tokscale`. Add a block with `content: { "mod": "tokscale" }` to a layout column; the recommended spot is the left sidebar below the Agents list. If you want to add it to a shipped layout, duplicate that layout first and edit the copy.

In a personal copy of the default layout, add this block to `sidebar-lists.children`, immediately after `agents`:

```json
{
  "id": "tokscale",
  "type": "block",
  "size": { "weight": 1 },
  "min": 90,
  "content": { "mod": "tokscale" }
}
```

The refresh button fetches quotas immediately. Each provider card can be collapsed manually: click anywhere on a collapsed card to expand it, or double-click the header of an expanded card to collapse it. The provider and quota summary stay visible while collapsed; plan details appear when expanded. When the sidebar is expanded, double-click the **AI Quotas** title to switch between full and compact modes. A sidebar narrower than 160 px uses the narrow layout.

Open the settings button to choose **All providers** or **Only providers with an open agent**. The latter shows quota providers that match an agent currently open in Herdr. The same settings panel offers update preferences and **Check now**.

If the terminal can find `tokscale` but Herdr cannot, make sure the executable is available in the environment used to start the app.

## Updates

The panel checks the published version in `janjusti/herdr-tokscale` on GitHub at most once every 24 hours while the Herdr window is visible. The settings button offers **Ask before installing** (the default) or **Install automatically**, and includes **Check now**. In manual mode, a newer version appears with **Update** and **Later**; automatic mode installs it after a successful check. Installing replaces the managed files in `mods/tokscale` with the files from that published commit and hot reloads the mod. **Later** snoozes that version for seven days. Increment `version.json` for each mod code release; local code edits without a version bump do not trigger an update.

## Privacy

The mod runs `tokscale usage --json` locally. Tokscale may read locally configured provider credentials and query provider APIs to retrieve quotas; the panel may display an account name or email, plan, and quota values. Antigravity data is synced by Tokscale into its local cache; this mod does not run the sync command. While the Herdr window is visible, the panel also fetches public status feeds for Codex CLI (`status.openai.com/feed.rss`), Grok Build and Cursor CLI (`status.x.ai/feed.xml`), and Google Antigravity (`status.cloud.google.com/incidents.json`), normally every five minutes, to show active incidents. Update checks contact GitHub at most once every 24 hours; installing an update downloads the published mod files from GitHub and replaces the matching files under `mods/tokscale`. Status-feed and update requests do not include Tokscale usage output or account details.

Panel preferences and update mode are stored in a structured Tokscale settings value in Herdr shared state; update-check status is stored separately there. Installing an update replaces the managed files; it does not merge or preserve local edits to those files.

Pace and exhaustion projections are estimates based on the returned data, not guarantees of future usage.

# Tokscale for Herdr

A panel for viewing the Cursor and Codex quotas reported by Tokscale in Herdr.

![Tokscale for Herdr](preview.png)

## Requirements

- Herdr with mod support.
- The `tokscale` CLI installed and available in Herdr's environment, with provider sessions configured.
- `tokscale usage --json` returning a JSON list. Run this command in a terminal to check the installation; its output may contain account details.

Follow Tokscale's [official installation instructions](https://github.com/junhoyeo/tokscale#installation) and [quota setup guide](https://github.com/junhoyeo/tokscale#subscription-usage). CLI version 4.23.1 provides `usage --json`. For Cursor, sign in to the desktop app or configure a session with `tokscale cursor login`. For Codex, sign in with the Codex CLI or follow Tokscale's instructions to import the account.

## Install in Herdr

Ask your Herdr agent to add this repository as a mod and place a block with `content: { "mod": "tokscale" }` in a layout column. Unless you specify another location, place it in the left sidebar below the Agents list. If the layout is shipped with Herdr, duplicate it before editing.

In the default layout, append this block to `sidebar-lists.children`, immediately after `agents`:

```json
{
  "id": "tokscale",
  "type": "block",
  "size": { "weight": 1 },
  "min": 90,
  "content": { "mod": "tokscale" }
}
```

The refresh button fetches quotas immediately. When data is available and the sidebar is expanded, double-click the title to switch between full and compact modes; the panel adjusts its height. When the sidebar is narrower than 160 px, the panel uses its narrow layout.

If the terminal can find `tokscale` but Herdr cannot, make sure the executable is available in the environment used to start the app.

## Privacy

The mod runs `tokscale usage --json` locally and may display an account name or email, plan, and quotas. It stores only the display-mode preference in `localStorage`. Tokscale itself controls its credential and network access behavior.

Pace and exhaustion projections are estimates based on the returned data, not guarantees of future usage.

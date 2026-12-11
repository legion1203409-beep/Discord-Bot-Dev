# Bot error monitoring

The API server and Discord bot send caught errors through the central error manager. Records are stored in the existing `bot_state` table, so this feature does not require a database schema migration.

## Optional environment settings

| Variable | Purpose | Default |
| --- | --- | --- |
| `ERROR_LOG_CHANNEL_ID` | Discord text channel for error embeds. The bot needs permission to view and send messages there. | No channel notifications |
| `ERROR_OWNER_IDS` | Comma- or space-separated Discord user IDs allowed to view stack traces and clear all servers' records. | No configured owners |
| `ERROR_ALERT_THRESHOLD` | Repeated matching errors needed to escalate to critical. Valid range: 2–100. | `5` |
| `ERROR_RETENTION_DAYS` | How long records remain in the persistent ledger. Valid range: 1–365 days. | `30` |

The channel receives a sanitized summary without stack traces. Critical errors can send stack traces by direct message to configured owners only. If notification settings are absent or Discord cannot deliver an alert, the error remains in the persistent ledger.

## Discord commands

The `/errors` command is available to server administrators and configured owners:

- `/errors latest` — recent records for the current server.
- `/errors view error_id:ERR-XXXXXX` — details; only configured owners see a stack trace.
- `/errors stats` — counts by severity and component.
- `/errors acknowledge error_id:ERR-XXXXXX` — mark a record as reviewed.
- `/errors clear` — request deletion of this server's records; a second button confirmation is required.
- `/errors clear all:true` — owner-only request to delete all servers' records; also requires confirmation.

## Checks

From the imported project root:

```sh
pnpm --dir artifacts/api-server run typecheck
pnpm --dir artifacts/api-server exec vitest run
```

Discord's global slash commands register when the bot starts. Live channel alerts and slash-command behavior require the bot to be running with the relevant environment settings; they are not exercised by the unit tests.

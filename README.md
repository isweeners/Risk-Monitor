# Global Risk Monitor

A summary hub for the World War, AI Bubble and Executive Impeachment Risk dashboards, with live scores, direction, confidence, a shared 0–10 historical chart, and links to all detailed assessments. The summary uses risk = 10 − stored stability score and preserves the common 5.00 reference; it is not a calibrated probability, and the indexes are not directly comparable probabilities.

## Install in central Compose

On the Docker host, as the owner of the appdata and central Compose files:

```bash
curl -fsSL https://raw.githubusercontent.com/isweeners/Risk-Monitor/main/install.sh -o /tmp/install-risk-monitor.sh && bash /tmp/install-risk-monitor.sh
```

The installer adds only the `risk-monitor` service to `~/.docker/compose/docker-compose.override.yml`, backs up the original, validates the full Compose configuration, and starts only this service on 8082. Both existing dashboard directories are mounted read-only with no duplicate data or new update schedule. It verifies the summary, all three subpages, and their JSON routes over local HTTP.

Configure one Nginx Proxy Manager host with a valid HTTPS certificate for `risk.cyberhub.net` to the Docker host on port 8082. The routes are:

- `/` — summary
- `/worldwar/` — World War Risk
- `/ai/` — AI Bubble Risk
- `/impeachment/` — Executive Impeachment Risk

The original World War proxy need not change. The two data files remain authoritative in their existing projects.

**Rollback:** from the central Compose directory, stop and remove only `risk-monitor` with `docker compose rm -sf risk-monitor`, then review and restore the printed override backup if no unrelated edits have been made since installation. Existing appdata and source datasets remain intact.

## Prediction Market Signals

On an already installed Risk Monitor, including a new installation, enable
the read-only Polymarket panel and the host collector:

```bash
curl -fsSL https://raw.githubusercontent.com/isweeners/Risk-Monitor/main/update-signals.sh -o /tmp/update-risk-signals.sh && bash /tmp/update-risk-signals.sh
```

The upgrade backs up the summary files and crontab, verifies the summary assets
over localhost and schedules only one tagged job every 30 minutes. It uses
Python 3 standard-library HTTP and the official public Gamma and Data API v2,
without an account, key, transaction, or wallet. No Compose, nginx, proxy or
risk scoring changes are required. The feed is served as local static JSON,
`/data/polymarket.json`; browsers refresh every minute. Only the source script
and UI are committed, not copied or synthetic market data.

Contracts are discovered by relevant question topics, require active binary YES/NO
markets and future deadlines, at least $5,000 reported liquidity, $500 24-hour
volume, and quoted spreads no wider than 10 percentage points. Up to four
distinct topics/events per risk group are displayed, prioritized on recent
volume; actual coverage may vary. The displayed YES percentage is the
bid/ask midpoint; 7-day movement is from recorded historical prices on the
same outcome, only when observations cover the week. Market contract rules and
deadlines differ; the panel is supplemental sentiment rather than a probability
of the risk index itself, and no market move directly changes either score.

On API errors the last successful snapshot is retained, shown as stale
after 75 minutes (or flagged immediately if partial collection is recorded).
The UI explicitly identifies missing history and insufficient market coverage.
Debug with `tail -n 30 ~/.config/appdata/risk-monitor/polymarket-sync.log`.
The installer prints an exact backup path for manual rollback (restore the
prior summary assets and remove only the tagged `# risk-monitor-polymarket`
cron entry, keeping any other subsequent edits).

API references:
- https://docs.polymarket.com/market-data/discover-markets
- https://docs.polymarket.com/market-data/market-details
- https://docs.polymarket.com/migrate/data-api-v1-to-v2

## Executive impeachment risk

On an existing installation with signals, run as the app owner:

```bash
curl -fsSL https://raw.githubusercontent.com/isweeners/Risk-Monitor/main/update-impeachment.sh -o /tmp/update-impeachment.sh && bash /tmp/update-impeachment.sh
```

Open /impeachment/. The installer backs up the affected files, verifies their HTTP contents on port 8082 and restores backups on verification failure. It leaves Compose, cron and proxies alone. Run it again to pull future GitHub revisions. Browser refresh reads the installed snapshot.

site/impeachment.json stores stability (10 minus displayed risk) and signed stability changes, like the other sources. Nov 21 through Dec 29, 2026 are provisional reconstructions from the prior review. The index tracks House adoption of articles against any covered official within 12 months. Source links support events only. Watchlist entries are a limited search of 119th Congress resolutions against current officials. Recheck the roster and bill status at each review.

### Individual risk scores

Each official starts at 5.00 with low confidence. Keep adjustments in chronological order for the same person and office. Append only new evidence with date (YYYY-MM-DD), signed delta, reason and HTTPS source. Update confidence (Low, Moderate or High) and asOf on review. Do not reapply old events. Empty reviews preserve the previous score. Start a fresh list for a replacement official. Scores clamp to 0–10 after each adjustment. The dashboard calculates individual scores directly from these changes, independently of the aggregate stability series. The initial referral weights are documented on the page.

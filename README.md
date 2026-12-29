# Global Risk Monitor

A summary hub for the World War and AI Bubble Risk dashboards, with live scores, direction, confidence, a shared 0–10 historical chart, and links to both original detailed assessments. The summary uses risk = 10 − stored stability score and preserves the common 5.00 reference; it is not a calibrated probability, and the indexes are not directly comparable probabilities.

## Install in central Compose

On the Docker host, as the owner of the appdata and central Compose files:

```bash
curl -fsSL https://raw.githubusercontent.com/isweeners/Risk-Monitor/main/install.sh -o /tmp/install-risk-monitor.sh && bash /tmp/install-risk-monitor.sh
```

The installer adds only the `risk-monitor` service to `~/.docker/compose/docker-compose.override.yml`, backs up the original, validates the full Compose configuration, and starts only this service on 8082. Both existing dashboard directories are mounted read-only with no duplicate data or new update schedule. It verifies the summary, both subpages, and their JSON routes over local HTTP.

Configure one Nginx Proxy Manager host with a valid HTTPS certificate for `risk.cyberhub.net` to the Docker host on port 8082. The routes are:

- `/` — summary
- `/worldwar/` — World War Risk
- `/ai/` — AI Bubble Risk

The original World War proxy need not change. The two data files remain authoritative in their existing projects.

**Rollback:** from the central Compose directory, stop and remove only `risk-monitor` with `docker compose rm -sf risk-monitor`, then review and restore the printed override backup if no unrelated edits have been made since installation. Existing appdata and source datasets remain intact.

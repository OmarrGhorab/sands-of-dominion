# Deployment

Nothing is deployed yet. This page covers running everything on one machine, hosting the client on Cloudflare, and
what to do when something goes wrong.

## Everything on one machine

Needs Docker with Compose, and `build/sod.wasm` from `tools/scripts/build-engine.sh`.

```sh
cp deployment/.env.example deployment/.env    # then set the two passwords
cd deployment && docker compose up --build --detach --wait
```

The game is at <http://localhost:8080>, Grafana at <http://localhost:3000> (user `admin`).

| Service | Does | Reachable from |
|---|---|---|
| `web` | Caddy: client files, TLS, passes `/api` and `/ws` on | outside |
| `server` | The Rust server | `web`, Prometheus |
| `postgres`, `redis` | Data | `server` only |
| `prometheus`, `grafana` | Metrics, alerts, dashboard | Grafana from the machine itself |

On a public machine set `SITE_ADDRESS`, `HTTP_PORT=80`, `HTTPS_PORT=443` and `CLIENT_ORIGINS` in `.env`, point the
domain at it, and open ports 80 and 443. Caddy fetches the certificate. `PROXY_HOPS` is 1 because only Caddy stands in
front; with another proxy before it, such as Cloudflare's orange cloud, per-address limits would see that proxy, so
keep the API's DNS record unproxied.

**How large a machine.** For each core the server starts about seven matches of ten realms, or thirty-five duels, and a
large match takes about 25 MB of memory. That leaves a fifth of the cores free, see
[the measurement](NETWORK_PROTOCOL.md#a-full-server-with-the-real-engine). The server counts for itself; `MAX_MATCHES` only
sets a lower ceiling, for a machine that has other work.

`.env.example` explains every setting. Google sign-in, Sentry and S3 or R2 storage stay off until their variables are
set, and the client is told so by `/api/info`.

## Client on Cloudflare, server elsewhere

Both must share a site, for example `play.example.com` and `api.example.com`, or browsers withhold the session cookie.

The workflow **Deploy** (Actions, started by hand) publishes both. Each part is skipped with a notice while its
settings are missing:

| Setting in GitHub | Kind | For |
|---|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secret | client; the token needs "Workers Scripts: Edit" |
| `API_HOST` | variable | client; host name of the server, without `https://` |
| `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` | secret | server |
| `DEPLOY_TARGET` | variable | server; `user@host` |

Before the first server deployment, install Docker on the host, put `.env` into `~/sod/deployment/`, and run
`docker login ghcr.io` there if the images are private. Then set the domain of the client in Cloudflare, and
`CLIENT_ORIGINS` and `SITE_ADDRESS` on the host.

## Routine

All commands run in `deployment/` on the host.

- **Update.** Run the workflow, or `docker compose up --build --detach --wait`. The server saves its matches, tells
  players to come back, and resumes the matches within seconds. If `sod.wasm` changed, running matches end without a
  result instead ([0042](decisions/0042-crash-recovery.md)), so look at "Players and matches" in Grafana first.
- **Roll back.** Set the previous `SERVER_IMAGE` and `CLIENT_IMAGE` in `.env`, then `docker compose up --detach --wait`.
  If the newer version brought a migration, restore the backup from before it as well.
- **Back up.** `scripts/backup.sh /var/backups/sod` every night from cron, and copy the result to another machine. It
  keeps 14 days.
- **Restore.** `scripts/restore.sh /var/backups/sod/<time> --yes`. Practice it on another machine.
- **Moderators.** `docker compose exec server sod-server moderator <player name>`. The person must already have an account.
  After signing in again they find a page *Reports* under *Multiplayer*, and can mute or ban from anybody's profile.
- **New season.** It begins by itself after 90 days. `docker compose exec server sod-server season "Season 2"` begins one
  earlier. Ratings start halfway between the old one and 1500; old ones remain.

## When something is wrong

Start with `docker compose ps`, `docker compose logs --tail 100 server` (JSON, without personal data), and Grafana.

| Sign | Likely cause | Do |
|---|---|---|
| `server` does not start, "ABI" in the log | `sod.wasm` and server come from different versions | Build both from the same commit |
| `server` does not start, "is not set" or "is not valid" | Setting in `.env` | Compare with `.env.example` |
| Players can open the page but not sign in | `CLIENT_ORIGINS` differs from the address in the browser, or the two hosts are not on one site | Correct it, then `docker compose up -d` |
| "Version mismatch" for players | The client is older than the server | Reload; if it stays, deploy the client |
| Alert *MatchesFallBehind* | Too little processor time | Set `MAX_MATCHES` below what runs now, or take a larger machine |
| Alert *RecordsFail* | PostgreSQL or storage is down or full | `df -h`. Records wait in memory and are written once it works again; do not restart before that |
| Views skipped for one player | That player's connection | Nothing |
| One address floods the server | | `sod_rate_limited_total` shows it is refused; block it in the firewall |

If the machine is lost: new machine, `.env` from your password store, latest backup, `restore.sh`, change DNS.

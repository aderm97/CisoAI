# Hosting CisoAI on a Hostinger KVM VPS

One VPS runs the whole stack in Docker, with Caddy in front for HTTPS.

```
Internet ──443──▶ Caddy ──/api/auth/*, /api/proxy/*, pages──▶ ui (Next.js :3000)
                        ──/api/*  (REST + SSE)───────────────▶ api (Hono :3001) ──▶ docker.sock (per-org workspaces)
                        ──/ws/*   (WebSockets)───────────────▶ api
                                                worker (BullMQ, scan tools) ──┐
                                   postgres + redis (internal network only) ◀─┘
```

| File | Runs where | Purpose |
|---|---|---|
| `provision.sh` | VPS, as root, once | Docker, ufw (22/80/443 only), fail2ban, swap, unattended upgrades, `cisoai` deploy user, key-only SSH |
| `docker-compose.prod.yml` | VPS | Production stack |
| `Caddyfile` | VPS | HTTPS + path routing |
| `.env.production.example` | reference | Every setting the server's `/opt/cisoai/.env` holds |
| `remote-deploy.sh` | VPS | Unpack release, build images, migrate DB, restart, health check |
| `rollback.sh` | VPS | Swap back to the previous release |
| `backup.sh` | VPS, nightly cron | `pg_dump` to `/opt/cisoai/backups`, keeps 7 days |
| `create-admin.mjs` | VPS, in the api image | Create or reset an admin login (password prompted, never echoed) |
| `deploy.ps1` | this PC | Drives all of the above over SSH |

## Sizing

The app containers are capped at about 5.5 GB RAM, plus 2 GB for each per-org workspace container the API starts. KVM 2 (8 GB) runs it; KVM 4 (16 GB) leaves room for scans and builds. The first image build downloads a large toolset, so allow 20 GB or more of free disk.

## First-time setup

1. **SSH key on this PC** (already done if `~/.ssh/cisoai_hostinger` exists):
   ```powershell
   ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\cisoai_hostinger -C cisoai-deploy
   ```
2. **Put the public key on the VPS.** Either add it in hPanel (VPS, then Settings, then SSH keys) or run this once and type the root password when asked:
   ```powershell
   Get-Content $env:USERPROFILE\.ssh\cisoai_hostinger.pub | ssh root@<VPS-IP> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```
3. **DNS:** create an `A` record for your hostname (for example `app.yourdomain.com`) pointing at the VPS IP. Caddy can only get a certificate once this resolves.
4. **Provision the server** (also turns off SSH password logins):
   ```powershell
   .\deploy\deploy.ps1 -Server <VPS-IP> -Action Provision
   ```
5. **Create the server's `.env`** (new DB password and `AUTH_SECRET`; AI keys copied from your local `.env`):
   ```powershell
   .\deploy\deploy.ps1 -Server <VPS-IP> -Action InitEnv -Domain app.yourdomain.com
   ```
6. **Deploy:**
   ```powershell
   .\deploy\deploy.ps1 -Server <VPS-IP>
   ```
7. **Create your admin login** (interactive, so run it in your own terminal):
   ```powershell
   .\deploy\deploy.ps1 -Server <VPS-IP> -Action CreateAdmin
   ```

## Day to day

- Redeploy after code changes: `.\deploy\deploy.ps1 -Server <VPS-IP>`
- Status and health: `-Action Status`. Logs: `-Action Logs`
- Roll back: `ssh cisoai@<VPS-IP> bash /opt/cisoai/app/deploy/rollback.sh`
- Change a setting: `ssh cisoai@<VPS-IP>`, then `nano /opt/cisoai/.env`, then redeploy. Do not change `POSTGRES_PASSWORD` after the first deploy: the database keeps the original one.
- Web terminal (optional, root shell, never public):
  ```bash
  docker compose -p cisoai -f /opt/cisoai/app/deploy/docker-compose.prod.yml --env-file /opt/cisoai/.env --profile shell up -d console-shell
  ```
  Then from this PC run `ssh -L 8888:127.0.0.1:8888 cisoai@<VPS-IP>` and open http://localhost:8888.

## Security notes

- Only ports 22, 80 and 443 are reachable. Postgres, Redis, the API and the UI sit on the internal Docker network.
- The API mounts `/var/run/docker.sock` to manage workspaces, which is root-equivalent on the host. Keep `AUTH_MODE=production` and strong admin passwords.
- `AUTH_MODE=demo` lets anyone who knows `DEMO_PASSWORD` sign in as admin. Don't use it on a public host.
- Scans run from the VPS IP. Only scan targets you're authorized to test, and check Hostinger's acceptable-use policy about outbound scanning; abuse reports can get a VPS suspended.
- Backups in `/opt/cisoai/backups` sit on the same disk. Copy them off the box, or turn on Hostinger's VPS backups or snapshots.

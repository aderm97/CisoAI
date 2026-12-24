#!/usr/bin/env bash
# =============================================================================
# CisoAI - one-time VPS provisioning (Hostinger KVM, Ubuntu 22.04 / 24.04)
# =============================================================================
# Run as root on a fresh VPS:
#   bash provision.sh
#
# What it does (idempotent, safe to re-run):
#   - updates the OS, enables unattended security upgrades
#   - installs Docker Engine + compose plugin from Docker's official repo
#   - creates a non-root deploy user (docker group, key-only SSH)
#   - adds swap if the box has none
#   - firewall: only 22, 80, 443 open; fail2ban on SSH
#   - SSH: disables password logins (only after a key is in place)
#
# Tunables (env vars):
#   DEPLOY_USER=cisoai      name of the deploy user
#   SWAP_SIZE=4G            swap file size if none exists
#   DISABLE_ROOT_LOGIN=0    1 = forbid root SSH entirely (do this once you have
#                           confirmed you can log in as DEPLOY_USER)
#   TZ_NAME=UTC             server timezone
# =============================================================================
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-cisoai}"
SWAP_SIZE="${SWAP_SIZE:-4G}"
DISABLE_ROOT_LOGIN="${DISABLE_ROOT_LOGIN:-0}"
TZ_NAME="${TZ_NAME:-UTC}"
APP_DIR=/opt/cisoai

export DEBIAN_FRONTEND=noninteractive

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[warn] %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m[fail] %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "Run as root."
. /etc/os-release
[[ "$ID" == "ubuntu" || "$ID" == "debian" ]] || die "Unsupported OS: $ID (expected Ubuntu or Debian)."

# -----------------------------------------------------------------------------
log "System update"
# -----------------------------------------------------------------------------
apt-get update -y
apt-get -y -o Dpkg::Options::="--force-confold" upgrade
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg ufw fail2ban unattended-upgrades \
  git jq htop rsync tar gzip cron
timedatectl set-timezone "$TZ_NAME" || true

cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

# -----------------------------------------------------------------------------
log "Docker Engine"
# -----------------------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "Docker already installed: $(docker --version)"
fi

# Rotate container logs so they can't fill the disk.
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat >/etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true
}
EOF
  systemctl restart docker
else
  warn "/etc/docker/daemon.json exists; left unchanged (check it has log rotation)."
fi
systemctl enable --now docker

# -----------------------------------------------------------------------------
log "Deploy user: $DEPLOY_USER"
# -----------------------------------------------------------------------------
if ! id -u "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG docker,sudo "$DEPLOY_USER"
# Membership of the docker group is already root-equivalent, so passwordless
# sudo adds little risk and lets deploys run unattended.
echo "$DEPLOY_USER ALL=(ALL) NOPASSWD:ALL" >/etc/sudoers.d/90-$DEPLOY_USER
chmod 0440 /etc/sudoers.d/90-$DEPLOY_USER
visudo -cf /etc/sudoers.d/90-$DEPLOY_USER >/dev/null

USER_HOME=$(getent passwd "$DEPLOY_USER" | cut -d: -f6)
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$USER_HOME/.ssh"
if [[ -s /root/.ssh/authorized_keys ]]; then
  touch "$USER_HOME/.ssh/authorized_keys"
  # Append root's keys that the deploy user doesn't have yet.
  while IFS= read -r key; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    grep -qxF "$key" "$USER_HOME/.ssh/authorized_keys" || echo "$key" >>"$USER_HOME/.ssh/authorized_keys"
  done </root/.ssh/authorized_keys
  chown "$DEPLOY_USER:$DEPLOY_USER" "$USER_HOME/.ssh/authorized_keys"
  chmod 600 "$USER_HOME/.ssh/authorized_keys"
fi

install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR" "$APP_DIR/backups" "$APP_DIR/incoming"

# -----------------------------------------------------------------------------
log "Swap"
# -----------------------------------------------------------------------------
if swapon --show --noheadings | grep -q .; then
  echo "Swap already active."
else
  fallocate -l "$SWAP_SIZE" /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=$(( ${SWAP_SIZE%G} * 1024 ))
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
echo 'vm.swappiness=10' >/etc/sysctl.d/99-cisoai.conf
sysctl --system >/dev/null

# -----------------------------------------------------------------------------
log "Firewall (ufw) + fail2ban"
# -----------------------------------------------------------------------------
# Note: Docker writes its own iptables rules, so ports published by containers
# bypass ufw. The production compose file only publishes 80/443 (Caddy) and
# binds everything else to 127.0.0.1 or keeps it on the internal network.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

cat >/etc/fail2ban/jail.d/cisoai.local <<'EOF'
[sshd]
enabled  = true
backend  = systemd
maxretry = 5
findtime = 10m
bantime  = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# -----------------------------------------------------------------------------
log "SSH hardening"
# -----------------------------------------------------------------------------
# sshd keeps the FIRST value it reads for each option, and files in
# sshd_config.d are read in name order, so this must sort before
# 50-cloud-init.conf (which turns password auth back on).
if [[ -s "$USER_HOME/.ssh/authorized_keys" ]]; then
  ROOT_POLICY="prohibit-password"
  [[ "$DISABLE_ROOT_LOGIN" == "1" ]] && ROOT_POLICY="no"
  cat >/etc/ssh/sshd_config.d/01-cisoai-hardening.conf <<EOF
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin ${ROOT_POLICY}
MaxAuthTries 4
X11Forwarding no
EOF
  sshd -t
  systemctl reload ssh 2>/dev/null || systemctl reload sshd
  echo "Password SSH logins disabled; root login: ${ROOT_POLICY}."
else
  warn "No SSH key found for $DEPLOY_USER - password logins left ENABLED. Add a key and re-run."
fi

# -----------------------------------------------------------------------------
log "Done"
# -----------------------------------------------------------------------------
cat <<EOF

  Docker:       $(docker --version)
  Compose:      $(docker compose version --short)
  Deploy user:  $DEPLOY_USER  (log in with: ssh $DEPLOY_USER@<server-ip>)
  App dir:      $APP_DIR
  Firewall:     $(ufw status | head -1)
  Memory:       $(free -h | awk '/Mem:/ {print $2}') RAM, $(free -h | awk '/Swap:/ {print $2}') swap

Next: create $APP_DIR/.env (see deploy/.env.production.example), then deploy.
EOF

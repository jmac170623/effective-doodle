#!/usr/bin/env bash
# Provisions a small, locked-down forward proxy so ZentrumHub can whitelist
# this one box's IP address instead of Vercel's dynamic serverless egress
# IPs. Run this ONCE, as root, on a brand-new Debian or Ubuntu VPS (nothing
# else should be running on this box).
#
# What it sets up:
#   - Squid, configured as a CONNECT-only forward proxy: it will only ever
#     relay an encrypted tunnel (never decrypt it), and only to ZentrumHub's
#     two hostnames on port 443. Everything else - any other destination,
#     any plain (non-HTTPS) request - is denied.
#   - A single proxy username/password (auto-generated, printed at the end).
#     Since Vercel's own outbound IPs aren't fixed, this box can't restrict
#     by source IP the way a normal firewall rule would - the password is
#     the only gate, so treat it like any other production secret.
#   - A firewall (ufw) that only allows SSH in plus the proxy port - nothing
#     else reachable from the internet.
#   - fail2ban, banning repeat proxy-auth failures and the usual SSH
#     brute-force attempts.
#   - Unattended security upgrades, so the box doesn't quietly rot.
#
# See README.md in this folder for which VPS to buy, how to point 365
# Travel's backend at the result, and how to test it before relying on it.
set -euo pipefail

if [ "$(id -u)" != "0" ]; then
  echo "Run this as root (e.g. via sudo)." >&2
  exit 1
fi

PROXY_PORT=3128
PROXY_USER=zentrumhub
PROXY_PASS="$(openssl rand -base64 24 | tr -d '/+=' | head -c 32)"
ZENTRUMHUB_HOSTS="nexus.prod.zentrumhub.com rapidsearch.travel.zentrumhub.com"

echo "==> Installing squid, fail2ban, ufw, apache2-utils, unattended-upgrades..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq squid apache2-utils fail2ban ufw unattended-upgrades

echo "==> Writing Squid config (CONNECT-only, ZentrumHub hosts only, auth required)..."
cp /etc/squid/squid.conf /etc/squid/squid.conf.orig.bak 2>/dev/null || true

htpasswd -cb /etc/squid/passwords "$PROXY_USER" "$PROXY_PASS" >/dev/null
chown proxy:proxy /etc/squid/passwords
chmod 640 /etc/squid/passwords

cat > /etc/squid/squid.conf <<EOF
http_port ${PROXY_PORT}

auth_param basic program /usr/lib/squid/basic_ncsa_auth /etc/squid/passwords
auth_param basic realm ZentrumHub static-IP proxy
auth_param basic credentialsttl 2 hours
acl authenticated proxy_auth REQUIRED

acl SSL_ports port 443
acl CONNECT method CONNECT
acl zentrumhub_dst dstdomain ${ZENTRUMHUB_HOSTS}

# Only an authenticated client may CONNECT, only to ZentrumHub's own
# hostnames, only on port 443. Squid never terminates this tunnel - it just
# relays the encrypted bytes, so request bodies/API keys never reach this
# box in plaintext. Everything else (any other destination, any plain HTTP
# proxy request) is denied below.
http_access deny CONNECT !SSL_ports
http_access allow CONNECT authenticated zentrumhub_dst
http_access deny CONNECT
http_access deny all

# This box is a tunnel, not a cache - don't keep copies of anything (there's
# nothing cacheable in an opaque TLS tunnel anyway, but be explicit).
cache deny all

# Keep enough in the access log for fail2ban to act on auth failures /
# abuse attempts, without needless disk growth.
access_log /var/log/squid/access.log squid
logfile_rotate 3
EOF

echo "==> Configuring fail2ban for Squid auth failures and SSH..."
cat > /etc/fail2ban/filter.d/squid-auth.conf <<'EOF'
[Definition]
# Matches Squid's access log lines for a denied CONNECT (wrong/missing
# proxy credentials, or a destination outside the allow-list).
failregex = ^\S+\s+\d+\s+<HOST>\s+TCP_DENIED/(407|403)\s
ignoreregex =
EOF

cat > /etc/fail2ban/jail.d/zentrumhub-proxy.conf <<EOF
[sshd]
enabled = true

[squid-auth]
enabled = true
port = ${PROXY_PORT}
filter = squid-auth
logpath = /var/log/squid/access.log
maxretry = 5
findtime = 600
bantime = 3600
EOF

systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> Configuring the firewall (SSH + proxy port only)..."
ufw allow OpenSSH
ufw allow "${PROXY_PORT}/tcp"
ufw --force enable

echo "==> Enabling unattended security upgrades..."
echo 'Unattended-Upgrade::Allowed-Origins { "${distro_id}:${distro_codename}-security"; };' > /etc/apt/apt.conf.d/51unattended-upgrades-security
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

echo "==> Starting Squid..."
squid -k parse
systemctl enable --now squid
systemctl restart squid

PUBLIC_IP="$(curl -s --max-time 5 https://checkip.amazonaws.com || hostname -I | awk '{print $1}')"

echo ""
echo "================================================================"
echo "Done. This box's static outbound IP (give this to ZentrumHub):"
echo ""
echo "  ${PUBLIC_IP}"
echo ""
echo "Proxy URL to set as ZENTRUMHUB_PROXY_URL in Vercel (Settings ->"
echo "Environment Variables on the 365travel project), ALL environments:"
echo ""
echo "  http://${PROXY_USER}:${PROXY_PASS}@${PUBLIC_IP}:${PROXY_PORT}"
echo ""
echo "Keep that line somewhere safe (a password manager) - it won't be"
echo "printed again. Rerunning this script regenerates the password."
echo "================================================================"

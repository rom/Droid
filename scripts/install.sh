#!/usr/bin/env bash
# Installs, upgrades or uninstalls droid (Droid) as a hardened
# systemd service. Safe to run again: every step is idempotent.
#
# Usage: sudo scripts/install.sh [-b BINARY] [-p PORT] [--no-start]
#        sudo scripts/install.sh --uninstall
#   -b, --binary FILE  the droid binary          (default: bin/droid, see 'make build')
#   -p, --port PORT    game port; written to /etc/droid/config.json and allowed
#                      in the systemd unit via a drop-in (default: keep the
#                      configured port, 8097 for a new installation)
#       --no-start     install and enable, but do not (re)start the service
#       --uninstall    stop and remove the service, binary, units and MAC
#                      policy; /etc/droid, /var/lib/droid and the user stay
#   -h, --help         this text
#
# What it does:
#   * creates the system user/group "droid" (no login shell, no home)
#   * installs the binary to /usr/local/bin/droid (root:root 0755, atomically)
#   * creates /etc/droid/config.json if absent (from configs/droid.json when
#     present, else a built-in default) with dataDir /var/lib/droid
#   * creates /etc/droid (root:droid 0750), /etc/droid/tls (root:droid 0750,
#     *.pem root:droid 0640), /var/lib/droid (droid 0700) and the ACME
#     webroot /var/lib/droid/acme (root:droid 0750, read only for the game)
#   * installs deploy/systemd/* and, when the configured ports differ from
#     the defaults or are below 1024, the drop-in
#     /etc/systemd/system/droid.service.d/10-port.conf (SocketBindAllow,
#     CAP_NET_BIND_SERVICE)
#   * loads the SELinux module (SELinux enabled) or the AppArmor profile
#     (AppArmor enabled)
#   * enables and (re)starts droid.service and checks /healthz
set -euo pipefail

usage() { sed -n '2,/^set -euo/{/^set -euo/d;s/^# \{0,1\}//;p;}' "$0"; }
die() { echo "install: $*" >&2; exit 1; }

root=$(cd "$(dirname "$0")/.." && pwd)
bin=$root/bin/droid port="" start=1 uninstall=0
need_arg() { [ $# -ge 2 ] && [ -n "$2" ] || die "option $1 needs an argument"; }
while [ $# -gt 0 ]; do
  case "$1" in
    -b|--binary) need_arg "$@"; bin=$2; shift 2 ;;
    -p|--port) need_arg "$@"; port=$2; shift 2 ;;
    --no-start) start=0; shift ;;
    --uninstall) uninstall=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
if [ -n "$port" ]; then
  [[ $port =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "invalid port: $port"
fi

etc=/etc/droid
cfg=$etc/config.json
state=/var/lib/droid
acme=$state/acme
units=(droid.service droid-certs-reload.path droid-certs-reload.service)
dropin_dir=/etc/systemd/system/droid.service.d
dropin=$dropin_dir/10-port.conf
aa_profile=/etc/apparmor.d/usr.local.bin.droid
doc=/usr/local/share/doc/droid

selinux_on() { command -v selinuxenabled >/dev/null 2>&1 && selinuxenabled; }
apparmor_on() {
  command -v apparmor_parser >/dev/null 2>&1 \
    && [ "$(cat /sys/module/apparmor/parameters/enabled 2>/dev/null)" = Y ]
}

# ---------------------------------------------------------------------------
# uninstall
# ---------------------------------------------------------------------------
if [ "$uninstall" -eq 1 ]; then
  systemctl disable --now droid.service droid-certs-reload.path 2>/dev/null || true
  for u in "${units[@]}"; do rm -f "/etc/systemd/system/$u"; done
  rm -rf "$dropin_dir"
  systemctl daemon-reload
  rm -f /usr/local/bin/droid
  rm -rf "$doc"
  if command -v semodule >/dev/null 2>&1 && semodule -l 2>/dev/null | grep -qw '^droid'; then
    if command -v semanage >/dev/null 2>&1; then
      # port labels reference the module's type: remove them first
      semanage port -l -C 2>/dev/null | awk '$1 == "droid_port_t" {print $3}' | tr ',' '\n' \
        | while read -r p; do
            [ -n "$p" ] && semanage port -d -t droid_port_t -p tcp "${p// /}" 2>/dev/null || true
          done
    fi
    semodule -r droid || true
  fi
  if [ -f "$aa_profile" ]; then
    apparmor_parser -R "$aa_profile" 2>/dev/null || true
    rm -f "$aa_profile"
  fi
  echo "Uninstalled droid."
  echo "Kept: $etc (configuration, TLS), $state (scores, secret), the user 'droid'"
  [ -f /etc/letsencrypt/renewal-hooks/deploy/droid.sh ] \
    && echo "Kept: /etc/letsencrypt/renewal-hooks/deploy/droid.sh (remove it if you drop the certificate)"
  echo "Remove everything with:  rm -rf $etc $state && userdel droid"
  exit 0
fi

# ---------------------------------------------------------------------------
# JSON helpers (jq when available, a conservative sed fallback otherwise)
# ---------------------------------------------------------------------------
have_jq() { command -v jq >/dev/null 2>&1; }

# cfg_num KEY: first numeric value of "KEY" in the config (keys are unique:
# "port" is top level, "redirectPort" lives in "tls")
cfg_num() {
  if have_jq; then
    case "$1" in
      port) jq -r '.port // empty' "$cfg" ;;
      redirectPort) jq -r '.tls.redirectPort // empty' "$cfg" ;;
    esac
  else
    sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p" "$cfg" | head -n1
  fi
}

# json_edit FILE JQ-FILTER SED-SCRIPT: edit in place, keep owner and mode
json_edit() {
  local f=$1 tmp
  tmp=$(mktemp "$f.XXXXXX")
  if have_jq; then
    jq "$2" "$f" > "$tmp"
  else
    sed -e "$3" "$f" > "$tmp"
  fi
  chown --reference="$f" "$tmp"
  chmod --reference="$f" "$tmp"
  mv -f "$tmp" "$f"
}

# ---------------------------------------------------------------------------
# install / upgrade
# ---------------------------------------------------------------------------
[ -f "$bin" ] && [ -x "$bin" ] || die "binary $bin not found; run 'make build' first (or pass -b FILE)"
version=$("$bin" -version 2>/dev/null | head -n1 || true)
[ -n "$version" ] || die "$bin -version failed; is it a droid binary for this architecture?"
echo "installing $version"

# user and group
if ! getent group droid >/dev/null 2>&1; then
  groupadd --system droid
fi
if ! id droid >/dev/null 2>&1; then
  useradd --system --gid droid --no-create-home --home-dir "$state" \
    --shell "$(command -v nologin || echo /bin/false)" --comment "Undervattensbat game server" droid
  echo "created system user droid"
fi

# binary: copy next to the target and rename, so a running service is never
# executed from a half-written file
install -o root -g root -m 0755 "$bin" /usr/local/bin/.droid.new
mv -f /usr/local/bin/.droid.new /usr/local/bin/droid

# directories
install -d -o root -g droid -m 0750 "$etc" "$etc/tls"
install -d -o droid -g droid -m 0700 "$state"
install -d -o root -g droid -m 0750 "$acme"
for f in "$etc"/tls/*.pem; do
  [ -e "$f" ] || continue
  chown root:droid "$f"
  chmod 0640 "$f"
done
# private CA material from gen-selfsigned.sh -c stays root only
[ -d "$etc/tls/ca" ] && chown -R root:root "$etc/tls/ca" && chmod -R go-rwx "$etc/tls/ca"
# state files written by an older install or a manual run
find "$state" -mindepth 1 -maxdepth 1 ! -name acme -exec chown -R droid:droid {} +

# configuration
if [ ! -f "$cfg" ]; then
  tmpcfg=$(mktemp "$etc/.config.json.XXXXXX")
  if [ -f "$root/configs/droid.json" ]; then
    if have_jq; then
      jq --arg d "$state" --arg a "$acme" \
        '.dataDir = $d | .tls = ((.tls // {}) + {acmeWebroot: $a})
         | .sandbox = ((.sandbox // {}) + {enabled: true, user: "droid", group: "droid"})' \
        "$root/configs/droid.json" > "$tmpcfg"
    else
      sed -e "s#\"dataDir\"[[:space:]]*:[[:space:]]*\"[^\"]*\"#\"dataDir\": \"$state\"#" \
          -e "s#\"acmeWebroot\"[[:space:]]*:[[:space:]]*\"[^\"]*\"#\"acmeWebroot\": \"$acme\"#" \
          "$root/configs/droid.json" > "$tmpcfg"
      grep -q "\"dataDir\": \"$state\"" "$tmpcfg" \
        || echo "warning: could not set dataDir in $cfg (install jq); please check it" >&2
    fi
    echo "created $cfg from configs/droid.json"
  else
    cat > "$tmpcfg" <<JSON
{
  "listen": "0.0.0.0",
  "port": 8097,
  "dataDir": "$state",
  "logLevel": "info",
  "logFormat": "text",
  "trustProxyHeaders": false,
  "tls": {
    "cert": "",
    "key": "",
    "redirectPort": 0,
    "acmeWebroot": "$acme",
    "hsts": false,
    "minVersion": "1.2"
  },
  "sandbox": {
    "enabled": true,
    "user": "droid",
    "group": "droid",
    "strict": false,
    "noNewPrivs": true,
    "landlock": true,
    "seccomp": true,
    "dropCapabilities": true,
    "extraReadPaths": []
  }
}
JSON
    echo "created $cfg (built-in defaults)"
  fi
  chown root:droid "$tmpcfg"
  chmod 0640 "$tmpcfg"
  mv -f "$tmpcfg" "$cfg"
else
  chown root:droid "$cfg"
  chmod 0640 "$cfg"
fi

if [ -n "$port" ]; then
  cur=$(cfg_num port)
  if [ "$cur" != "$port" ]; then
    if [ -n "$cur" ]; then
      json_edit "$cfg" ".port = $port" \
        "0,/\"port\"[[:space:]]*:[[:space:]]*[0-9][0-9]*/s//\"port\": $port/"
    else
      json_edit "$cfg" ".port = $port" "0,/{/s//{\n  \"port\": $port,/"
    fi
    echo "set port $port in $cfg"
  fi
fi
port=$(cfg_num port)
port=${port:-8097}
redirect=$(cfg_num redirectPort)
redirect=${redirect:-0}

# validate as the service user: also proves that droid can read the config
# and TLS files with the permissions set above
check=(/usr/local/bin/droid -config "$cfg" -check-config)
if command -v runuser >/dev/null 2>&1; then
  runuser -u droid -- "${check[@]}"
elif command -v setpriv >/dev/null 2>&1; then
  setpriv --reuid=droid --regid=droid --init-groups -- "${check[@]}"
else
  "${check[@]}"
fi

# docs
if [ -f "$root/docs/SECURITY.md" ]; then
  install -d -m 0755 "$doc"
  install -m 0644 "$root/docs/SECURITY.md" "$doc/"
  [ -f "$root/README.md" ] && install -m 0644 "$root/README.md" "$doc/"
fi

# systemd units
for u in "${units[@]}"; do
  install -m 0644 "$root/deploy/systemd/$u" "/etc/systemd/system/$u"
done

# Ports: the unit allows binding 8097, 80 and 443 only, without capabilities.
# A drop-in widens SocketBindAllow for other ports and grants
# CAP_NET_BIND_SERVICE (dropped by droid after bind) for ports below 1024.
extra=() priv=0
for p in "$port" "$redirect"; do
  [ "$p" -eq 0 ] && continue
  case "$p" in 8097|80|443) ;; *) extra+=("$p") ;; esac
  [ "$p" -lt 1024 ] && priv=1
done
if [ ${#extra[@]} -gt 0 ] || [ "$priv" -eq 1 ]; then
  install -d -m 0755 "$dropin_dir"
  {
    if [ "$redirect" -ne 0 ]; then
      echo "# Written by scripts/install.sh for port $port and redirectPort $redirect."
    else
      echo "# Written by scripts/install.sh for port $port."
    fi
    echo "# Re-run the installer after changing ports in $cfg."
    echo "[Service]"
    for p in "${extra[@]}"; do echo "SocketBindAllow=tcp:$p"; done
    if [ "$priv" -eq 1 ]; then
      echo "# port below 1024: droid binds it, then drops the capability"
      echo "CapabilityBoundingSet=CAP_NET_BIND_SERVICE"
      echo "AmbientCapabilities=CAP_NET_BIND_SERVICE"
      echo "# a capability inside a private user namespace does not cover host ports"
      echo "PrivateUsers=no"
    fi
  } > "$dropin.new"
  chmod 0644 "$dropin.new"
  mv -f "$dropin.new" "$dropin"
  echo "wrote $dropin"
else
  rm -f "$dropin"
  rmdir "$dropin_dir" 2>/dev/null || true
fi

# mandatory access control
if selinux_on; then
  if [ -f /usr/share/selinux/devel/Makefile ] && command -v semanage >/dev/null 2>&1; then
    se_ports=("$port")
    [ "$redirect" -ne 0 ] && se_ports+=("$redirect")
    "$root/deploy/selinux/build.sh" --install "${se_ports[@]}"
  else
    echo "warning: SELinux is enabled but selinux-policy-devel/semanage are missing;" >&2
    echo "         droid runs without its own SELinux domain." >&2
  fi
elif apparmor_on; then
  install -m 0644 "$root/deploy/apparmor/usr.local.bin.droid" "$aa_profile"
  apparmor_parser -r "$aa_profile"
  echo "AppArmor profile loaded ($aa_profile)"
else
  echo "no SELinux/AppArmor: relying on systemd and the built-in sandbox"
fi

systemctl daemon-reload
systemctl enable droid.service >/dev/null
if [ -f "$etc/tls/fullchain.pem" ]; then
  systemctl enable droid-certs-reload.path >/dev/null
  [ "$start" -eq 1 ] && systemctl start droid-certs-reload.path
fi

if [ "$start" -eq 0 ]; then
  echo "Installed (not started). Start with:  systemctl start droid"
  exit 0
fi

systemctl restart droid.service
sleep 1
systemctl --no-pager --lines=5 status droid.service || true

scheme=http
if have_jq; then
  tls_cert=$(jq -r '.tls.cert // empty' "$cfg")
else
  tls_cert=$(sed -n 's/.*"cert"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$cfg" | head -n1)
fi
[ -n "$tls_cert" ] && scheme=https
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -k --max-time 5 "$scheme://127.0.0.1:$port/healthz" >/dev/null 2>&1; then
    echo "health check OK: $scheme://127.0.0.1:$port/healthz"
  else
    echo "warning: $scheme://127.0.0.1:$port/healthz did not answer; see journalctl -u droid" >&2
  fi
fi

cat <<EOF

Installed. Useful commands:
  journalctl -u droid -f                      logs
  systemd-analyze security droid.service      exposure score of the unit
  grep -E 'NoNewPrivs|Seccomp|Cap(Eff|Prm|Bnd)' /proc/\$(systemctl show -p MainPID --value droid)/status
TLS: scripts/gen-selfsigned.sh -c -d $etc/tls   or   scripts/letsencrypt.sh -d your.domain
EOF

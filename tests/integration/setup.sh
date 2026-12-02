#!/bin/bash
# Starts the SSH servers of the integration test and prepares a home folder for the app:
#   it-bastion  127.0.0.1:22231, signs in with the test key
#   it-target   reachable only from the bastion (ProxyJump), signs in with a password
#
# Usage: tests/integration/setup.sh <work folder>
# Stop the servers with tests/integration/teardown.sh.
set -euo pipefail

work="${1:?usage: $0 <work folder>}"
here="$(cd "$(dirname "$0")" && pwd)"

mkdir -p "$work/home/.ssh" "$work/home/Downloads" "$work/config" "$work/image"
chmod 700 "$work/home/.ssh"
rm -f "$work/home/.ssh/it_key" "$work/home/.ssh/it_key.pub"
ssh-keygen -q -t ed25519 -N "" -C exdexex-it -f "$work/home/.ssh/it_key"

cp "$here/sshd/Dockerfile" "$work/image/Dockerfile"
cp "$work/home/.ssh/it_key.pub" "$work/image/authorized_keys"
docker build -q -t exdexex-it-sshd "$work/image" >/dev/null

"$here/teardown.sh" >/dev/null 2>&1 || true
docker network create --internal exdexex-it-inner >/dev/null
docker run -d --name exdexex-it-target --hostname exdexex-it-target --network exdexex-it-inner exdexex-it-sshd >/dev/null
docker run -d --name exdexex-it-bastion --hostname exdexex-it-bastion -p 127.0.0.1:22231:22 exdexex-it-sshd >/dev/null
docker network connect exdexex-it-inner exdexex-it-bastion

cat > "$work/home/.ssh/config" <<'EOF'
Host it-bastion
    HostName 127.0.0.1
    Port 22231
    User tester
    IdentityFile ~/.ssh/it_key
Host it-target
    HostName exdexex-it-target
    User tester
    ProxyJump it-bastion
Host it-two-hops
    HostName 127.0.0.1
    User tester
    ProxyJump it-bastion, it-target
EOF

# Downloads go to ~/Downloads of the test home
printf 'XDG_DOWNLOAD_DIR="%s/home/Downloads"\n' "$work" > "$work/config/user-dirs.dirs"

for _ in $(seq 1 30); do
    if banner=$(timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/22231; head -c 8 <&3' 2>/dev/null) && [ "$banner" = "SSH-2.0-" ]; then
        echo "SSH servers ready; work folder: $work"
        exit 0
    fi
    sleep 1
done
echo "The bastion did not answer on 127.0.0.1:22231" >&2
exit 1

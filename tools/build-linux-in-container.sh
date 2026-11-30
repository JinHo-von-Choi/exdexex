#!/bin/sh
# Builds the Linux AppImage and .deb inside Ubuntu 22.04 (glibc 2.35), so that the
# native module node-pty also loads on Ubuntu 22.04+ and Debian 12+. A build on a newer
# system links node-pty against a newer glibc and the terminal interface fails to start
# on older servers.
#
# Usage (from the repository root):
#   docker run --rm -v "$PWD":/work -w /work [--platform linux/arm64] ubuntu:22.04 \
#       tools/build-linux-in-container.sh <x64|arm64|armv7l>
set -eu

arch="${1:?usage: $0 <x64|arm64|armv7l>}"
# Node 24 publishes no armv7l builds
case "$arch" in
    armv7l) node_version=22.23.5; node_arch=armv7l ;;
    arm64)  node_version=24.22.3; node_arch=arm64 ;;
    x64)    node_version=24.22.3; node_arch=x64 ;;
    *) echo "unknown arch: $arch" >&2; exit 2 ;;
esac

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl xz-utils python3 make g++ rsync git >/dev/null
if [ "$arch" != x64 ]; then
    # electron-builder downloads no fpm or 7-Zip builds for armv7l; use the distribution's
    apt-get install -y -qq --no-install-recommends ruby binutils p7zip-full >/dev/null
    gem install --no-document fpm >/dev/null
    export USE_SYSTEM_FPM=true
    export ELECTRON_BUILDER_7ZIP_PATH="$(command -v 7za)"
fi

curl -fsSL "https://nodejs.org/dist/v${node_version}/node-v${node_version}-linux-${node_arch}.tar.xz" | tar -xJ -C /usr/local --strip-components=1

# Install scripts of the build tools are not needed (some, like electron-winstaller's, fail
# on ARM); electron-builder rebuilds the app's native modules (node-pty) itself
npm ci --no-audit --no-fund --ignore-scripts
(cd src && npm ci --no-audit --no-fund --ignore-scripts)
npm run prebuild-linux
npm --prefix prebuild-src test
# electron-builder ships no armv7l host tools for AppImage, so armv7l gets the .deb only
if [ "$arch" = armv7l ]; then targets=deb; else targets="AppImage deb"; fi
./node_modules/.bin/electron-builder build -l $targets "--$arch" --publish never
npm run postbuild-linux

# Files created in the mounted folder belong to the caller, not to root
if [ -n "${HOST_UID:-}" ]; then chown -R "$HOST_UID:${HOST_GID:-$HOST_UID}" dist node_modules src/node_modules; fi

#!/usr/bin/env bash
# Makes the key that signs published Android builds, in a folder outside the
# repository:  scripts/create-release-key.sh <folder>
#
# Do this once, and keep a backup of the folder. Android only installs an
# update signed with the same key, so without it nobody can update the app.
set -euo pipefail

dir=${1:?usage: $0 <folder outside the repository>}
repo=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$dir"
dir=$(cd "$dir" && pwd)
case "$dir/" in "$repo/"*) echo "Choose a folder outside the repository." >&2; exit 1 ;; esac
if [ -e "$dir/release.keystore" ]; then echo "$dir already has a key." >&2; exit 1; fi

umask 077
KEY_PASSWORD=$(openssl rand -hex 24)
export KEY_PASSWORD
keytool -genkeypair -keystore "$dir/release.keystore" -storetype PKCS12 -alias release \
  -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Android release" \
  -storepass:env KEY_PASSWORD

cat > "$dir/signing.properties" <<PROPS
RELEASE_STORE_FILE=$dir/release.keystore
RELEASE_STORE_PASSWORD=$KEY_PASSWORD
RELEASE_KEY_ALIAS=release
PROPS
echo "Made $dir/release.keystore and $dir/signing.properties."
echo "Add the lines of signing.properties to ~/.gradle/gradle.properties to sign release builds."

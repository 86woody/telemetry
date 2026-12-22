#!/bin/zsh
emulate -L zsh
set -eu
cd "${0:A:h}"
for binary in node npm mkcert; do
  command -v "$binary" >/dev/null || { print -u2 "Missing $binary"; exit 1; }
done
(cd evals && npm ci --ignore-scripts --no-audit --no-fund && npm test)
cd collector
umask 077
mkdir -p certs
if [[ ! -e ca.pem && ! -e certs/localhost.pem && ! -e certs/localhost-key.pem ]]; then
  mkcert -cert-file certs/localhost.pem -key-file certs/localhost-key.pem localhost 127.0.0.1 ::1
  cp "$(mkcert -CAROOT)/rootCA.pem" ca.pem
elif [[ ! -s ca.pem || ! -s certs/localhost.pem || ! -s certs/localhost-key.pem ]]; then
  print -u2 "Incomplete TLS files under $PWD. Restore the matching certificate, key and CA before starting."
  exit 1
fi
print 'Ready. Source otel.zsh from your interactive Zsh session.'

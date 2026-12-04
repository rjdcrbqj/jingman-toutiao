#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
case "${1:-}" in
  --local-only) ;;
  ""|--preview)
    secret_file="${XDG_CONFIG_HOME:-$HOME/.config}/jingman-amazon-linux/cloudflare.env"
    if [[ -f "$secret_file" ]]; then
      set -a
      source "$secret_file"
      set +a
    fi
    : "${CLOUDFLARE_ACCOUNT_ID:?Cloudflare account ID is required}"
    : "${CLOUDFLARE_API_TOKEN:?Cloudflare D1 API token is required}"
    ;;
  *) printf '%s\n' 'Usage: bash run.sh [--local-only|--preview]' >&2; exit 2 ;;
esac
exec "${JINGMAN_NODE:-node}" scripts/amazon/daily.mjs config.json "$@"

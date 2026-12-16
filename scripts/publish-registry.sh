#!/usr/bin/env bash
# Lists server.json in the MCP registry.
# A new npm release can take several minutes to appear, so the publisher retries for 10 minutes.
# --skip-existing succeeds when this version is already listed with the same content, which is the case when a release does not bump the MCP package. Different content still fails.
set -euo pipefail

os=$(uname -s | tr '[:upper:]' '[:lower:]')
arch=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
curl -fsSL "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_${os}_${arch}.tar.gz" | tar xz mcp-publisher
./mcp-publisher login github-oidc
./mcp-publisher publish --skip-existing --retry-timeout 10m

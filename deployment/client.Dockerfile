# syntax=docker/dockerfile:1
# Build from the repository root after tools/scripts/build-engine.sh has written build/sod.wasm:
#   docker build -f deployment/client.Dockerfile -t sod-client .
FROM node:22-bookworm-slim AS build
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY build/sod.wasm /src/build/sod.wasm
COPY client .
# Empty means that the API has the same origin as the page, which is what the Caddyfile arranges.
ARG VITE_SERVER_URL=
ENV VITE_SERVER_URL=$VITE_SERVER_URL
RUN npm run build

FROM caddy:2.11-alpine
COPY deployment/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/client/dist /srv

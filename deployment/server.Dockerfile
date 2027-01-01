# syntax=docker/dockerfile:1
# Build from the repository root after tools/scripts/build-engine.sh has written build/sod.wasm:
#   docker build -f deployment/server.Dockerfile -t sod-server .
FROM rust:1.100-bookworm AS build
WORKDIR /src/server
COPY server .
# The caches keep dependencies compiled between builds. They are not part of the image, so the program is copied out.
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/src/server/target \
    cargo build --release --locked --package server --bin sod-server && cp target/release/sod-server /sod-server && mkdir /data

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /sod-server /usr/local/bin/sod-server
# A new volume takes over the owner of the directory it covers.
COPY --from=build --chown=nonroot:nonroot /data /data
COPY build/sod.wasm /sod.wasm
ENV SIMULATION_WASM=/sod.wasm STORAGE_URL=file:///data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s CMD ["sod-server", "health"]
ENTRYPOINT ["sod-server"]

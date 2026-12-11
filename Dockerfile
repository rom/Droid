# syntax=docker/dockerfile:1
# Droid (droid): tiny, static, non-root container image.
#
# Build:  docker build -t droid .
#         docker build --build-arg VERSION=$(git describe --tags --always) -t droid .
# Run (hardened):
#   docker run -d --name droid -p 8097:8097 -v droid-data:/data \
#     --read-only --cap-drop=ALL --security-opt=no-new-privileges \
#     --memory=256m --pids-limit=128 --cpus=2 \
#     droid
# TLS: mount the files read-only and pass the flags, e.g.
#   -v /etc/droid/tls:/tls:ro droid -tls-cert /tls/fullchain.pem -tls-key /tls/privkey.pem
# (the key must be readable by uid 65532). See docs/SECURITY.md, "Docker".
#
# No HEALTHCHECK: the final image has no shell, curl or wget, and a
# HEALTHCHECK can only run a program inside the container. Probe
# GET /healthz from outside instead (orchestrator HTTP probe, e.g. a
# Kubernetes httpGet livenessProbe on port 8097, path /healthz).

# go.mod requires Go 1.24; keep this in step with it.
ARG GO_VERSION=1.24

FROM golang:${GO_VERSION} AS build
ARG VERSION=dev
# Extra linker flags, e.g. --build-arg LDFLAGS="-X <pkg>.Version=1.2.3"
ARG LDFLAGS=""
WORKDIR /src
ENV CGO_ENABLED=0 GOFLAGS=-trimpath GOTOOLCHAIN=local
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN go build -buildvcs=false -ldflags "-s -w ${LDFLAGS}" -o /out/droid ./cmd/droid \
 && /out/droid -version \
 && mkdir -p /out/data

# distroless/static: no shell, no package manager, CA certs and tzdata only,
# runs as uid/gid 65532 ("nonroot").
FROM gcr.io/distroless/static-debian12:nonroot
LABEL org.opencontainers.image.title="droid" \
      org.opencontainers.image.description="Droid - street-fighting arcade game server" \
      org.opencontainers.image.source="https://github.com/rom/droid" \
      org.opencontainers.image.licenses="GPL-3.0-or-later"
COPY --from=build /out/droid /droid
COPY --from=build --chown=65532:65532 /out/data /data
USER 65532:65532
EXPOSE 8097
VOLUME ["/data"]
# The in-process sandbox (no_new_privs, Landlock, seccomp) still applies;
# there is nothing to setuid to as a non-root user, so that step is skipped.
ENTRYPOINT ["/droid", "-listen", "0.0.0.0", "-data-dir", "/data"]

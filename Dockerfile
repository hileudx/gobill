# syntax=docker/dockerfile:1

# Build frontend & Go di arsitektur runner (tanpa emulasi), lalu cross-compile
# ke arsitektur target (linux/amd64 atau linux/arm64).
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN NODE_OPTIONS=--max-old-space-size=1024 npm run build

# Backend (Go) → binary statis sesuai TARGETOS/TARGETARCH
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS gobuild
WORKDIR /src
ARG TARGETOS
ARG TARGETARCH
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY server ./server
COPY --from=web /src/server/webdist ./server/webdist
RUN --mount=type=cache,target=/root/.cache/go-build \
    GOOS="${TARGETOS:-$(go env GOOS)}" GOARCH="${TARGETARCH:-$(go env GOARCH)}" \
    GOMAXPROCS=2 CGO_ENABLED=0 go build -p 2 -trimpath -ldflags='-s -w' -o /app/gobill-go-bin ./server

# Runtime
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata su-exec \
    && adduser -D -H -u 10001 gobill
WORKDIR /app
COPY --from=gobuild /app/gobill-go-bin /app/gobill-go-bin
RUN mkdir -p /app/data/uploads /app/data/wa_auth && chown -R gobill:gobill /app
ENV TZ=Asia/Jakarta
EXPOSE 3000
# Bind-mount ./data dari host bisa milik root; perbaiki owner lalu turun ke uid gobill.
CMD ["sh", "-c", "chown -R gobill:gobill /app/data && exec su-exec gobill /app/gobill-go-bin"]

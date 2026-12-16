# Frontend (Vite) → out/
FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN NODE_OPTIONS=--max-old-space-size=1024 npm run build

# Runtime
# Binary Go di-build di mesin dev (linux/amd64, static) supaya server produksi
# 1 core / 1 GB tidak perlu compile modernc.org/sqlite (OOM saat go build).
# Rebuild binary: GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o gobill-linux-amd64 ./server
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata su-exec \
    && adduser -D -H -u 10001 gobill
WORKDIR /app
COPY gobill-linux-amd64 /app/gobill-go-bin
COPY --from=web /src/out /app/out
# public/ dipakai assetsImgHandler untuk logo statis (/assets/img/app-logo.webp)
COPY public /app/public
RUN mkdir -p /app/data/uploads /app/data/wa_auth && chown -R gobill:gobill /app
ENV TZ=Asia/Jakarta
EXPOSE 3000
# Bind-mount ./data dari host bisa milik root; perbaiki owner lalu turun ke uid gobill.
CMD ["sh", "-c", "chown -R gobill:gobill /app/data && exec su-exec gobill /app/gobill-go-bin"]

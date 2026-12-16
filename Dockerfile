# Frontend (Vite) → out/
FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN NODE_OPTIONS=--max-old-space-size=1024 npm run build

# Backend (Go, pure Go — modernc sqlite, tanpa CGO)
FROM golang:1.27-alpine AS api
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY server ./server
RUN CGO_ENABLED=0 go build -trimpath -o /gobill-go-bin ./server

# Runtime
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -H -u 10001 gobill
WORKDIR /app
COPY --from=api /gobill-go-bin /app/gobill-go-bin
COPY --from=web /src/out /app/out
RUN mkdir -p /app/data/uploads /app/data/wa_auth && chown -R gobill:gobill /app
USER gobill
ENV TZ=Asia/Jakarta
EXPOSE 3000
CMD ["/app/gobill-go-bin"]

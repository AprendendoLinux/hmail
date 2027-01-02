FROM node:24-alpine AS interface
WORKDIR /app
COPY interface/package.json interface/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY interface/ ./
RUN npm run build && node licencas.mjs > dist/licencas.txt

FROM golang:1.27-alpine AS servidor
WORKDIR /app
COPY servidor/go.mod servidor/go.sum ./
RUN go mod download
COPY servidor/ ./
COPY --from=interface /app/dist ./web
RUN sh licencas.sh . >> web/licencas.txt
RUN CGO_ENABLED=0 GOFLAGS=-p=4 go build -trimpath -ldflags="-s -w" -o /hmail .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=servidor /hmail /hmail
EXPOSE 8080
# Anexos e imagens de quem está escrevendo. Com o volume, dá para gravar aqui mesmo com read_only.
VOLUME ["/tmp"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["/hmail", "saude"]
ENTRYPOINT ["/hmail"]

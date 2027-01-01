# Monte a partir da raiz do projeto: docker build -f site/Dockerfile .
# A demonstração usa a mesma interface do Hmail.
FROM node:24-alpine AS interface
WORKDIR /app
COPY interface/package.json interface/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY interface/ ./
RUN npm run build
COPY site/demo/servidor.js site/demo/dados ./demo/
RUN set -eu; v=$(node -p "require('./package.json').version"); mkdir -p dist/demo/dados; \
    sed "s/const VERSAO = \"0.0.0\"/const VERSAO = \"$v\"/" demo/servidor.js > dist/demo/servidor.js; grep -q "VERSAO = \"$v\"" dist/demo/servidor.js; \
    sed "s#<script src=\"/tema.js\">#<script src=\"/demo/servidor.js?v=$(md5sum dist/demo/servidor.js | cut -c1-10)\"></script>&#" dist/index.html > dist/demo/index.html; \
    grep -q servidor.js dist/demo/index.html; rm dist/index.html demo/servidor.js; mv demo/* dist/demo/dados/

# Cada arquivo ganha no endereço uma marca do próprio conteúdo (?v=...): mudou o arquivo, muda o endereço, e
# nem o navegador, nem a Cloudflare, nem as redes sociais mostram a cópia antiga.
FROM alpine:3 AS marcas
COPY site/partes /site/partes
COPY site/publico /site/publico
COPY site/marcar.sh /
RUN sh /marcar.sh /site

FROM nginxinc/nginx-unprivileged:1.30-alpine
USER root
RUN sed -i 's/^worker_processes.*/worker_processes 2;/' /etc/nginx/nginx.conf
USER 101
COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/demo/nginx.inc /etc/nginx/demo.inc
COPY --from=marcas /site /site
COPY --from=interface /app/dist /site/publico
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO /dev/null http://127.0.0.1:8080/saude || exit 1

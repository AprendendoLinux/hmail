FROM nginxinc/nginx-unprivileged:1.30-alpine
USER root
RUN sed -i 's/^worker_processes.*/worker_processes 2;/' /etc/nginx/nginx.conf
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY partes /site/partes
COPY publico /site/publico
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO /dev/null http://127.0.0.1:8080/saude || exit 1

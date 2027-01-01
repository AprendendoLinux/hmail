# Os cabeçalhos do Hmail, mais blob: e data:, com que a demonstração entrega imagens e anexos sem servidor.
ssi off;
add_header Cache-Control "no-cache, no-transform" always;
add_header X-Robots-Tag noindex always;
add_header X-Content-Type-Options nosniff always;
add_header Referrer-Policy no-referrer always;
add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' data: blob:; frame-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" always;

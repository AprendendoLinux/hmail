# Hmail

Webmail próprio para o mailcow, com a organização e os hábitos do Gmail. Roda em um contêiner separado e conversa com o mailcow só por protocolos padrão (IMAP, ManageSieve e CardDAV), sem mudar nada nele.

**Versão 0.2.0 (em desenvolvimento).** Ainda não escreve nem envia mensagens.

![Caixa de entrada](imagens/entrada.png)

## Como funciona

| Parte | Onde | O que faz |
|---|---|---|
| Servidor | `servidor/` (Go) | Login por domínio, sincronização, ações, contatos e proxy de imagens |
| Filtros | mailcow (Sieve) | Regras de cada pessoa, guardadas e executadas pelo próprio mailcow |
| Interface | `interface/` (React + TypeScript) | Tudo o que a pessoa vê; vai embutida no servidor |
| Índice | MySQL | Cabeçalhos, conversas e cores dos marcadores. Se for apagado, é refeito a partir do mailcow (só as cores se perdem) |

- **Marcador = pasta IMAP.** Uma mensagem com dois marcadores tem cópia em duas pastas; o Hmail mostra uma só e mantém lida, estrela e exclusão iguais em todas. Aparece também no Outlook e no celular.
- **Nada se perde ao arquivar:** a última cópia nunca é apagada, vai para `Archive`. Antes de apagar uma cópia, o Hmail confere no servidor se existe outra.
- **Tempo real:** o Dovecot avisa as mudanças de todas as pastas (NOTIFY); uma ronda (a cada 20 s com alguém usando) cobre avisos perdidos e religa conexões que congelaram.
- **Conversas ou mensagens individuais:** cada pessoa escolhe em *Configurações > Geral*.
- **Senha:** fica cifrada na sessão com uma chave que depende do cookie do navegador e do `HMAIL_SEGREDO`.
- **E-mail em HTML é tratado como hostil:** limpeza (DOMPurify), quadro sem scripts e CSP. Imagens de fora só com permissão e sempre pelo proxy do Hmail.

## Busca e filtros

A busca entende os operadores do Gmail, em português ou inglês: `de:`, `para:`, `cc:`, `assunto:`, `tem:anexo` (ou `pdf`, `planilha`, `documento`, `imagem`), `arquivo:`, `maior:5M`, `menor:`, `depois:2026/12/01`, `antes:`, `mais_novo_que:7d`, `mais_antigo_que:`, `em:`, `marcador:`, `está:não-lida`, `lista:`, `"frase"`, `-excluir`, `OR`, `( )` e `{ }`. Cabeçalhos, nomes de anexos e o começo do texto vêm do índice; o resto do texto vem da busca do próprio mailcow.

Um filtro é uma busca mais o que fazer com as mensagens que chegarem. Ele vira um script Sieve chamado `hmail` na caixa da pessoa:

- Funciona com o Hmail fechado e vale para o Outlook e o celular.
- O script que já estava ativo (férias e regras do SOGo) é incluído, não substituído. Se a pessoa salvar preferências no SOGo, ele toma o lugar do Hmail, e **os filtros param até ela abrir o Hmail de novo**.
- Spam continua indo para o Spam, a não ser que o filtro diga "Nunca enviar para o spam".
- Apagar todos os filtros remove o script e deixa tudo como era antes.

## Login por domínio

`HMAIL_DOMINIOS` liga cada endereço a um domínio: `webmail.dominio1.com.br=dominio1.com.br|Nome da Empresa`. Nesse endereço, `usuario1` entra como `usuario1@dominio1.com.br`. Endereço não cadastrado é recusado.

## Desenvolvimento

1. Copie `docker-compose.exemplo.yml` para `docker-compose.yml` e troque os valores `TROQUE_*`.
2. Suba com `docker compose up -d --build`.

O mailcow de teste fica em `teste/mailcow` (versão 2026-12a, portas só internas):

```
cd teste/mailcow
docker compose up -d --no-deps netfilter-mailcow unbound-mailcow mysql-mailcow redis-mailcow memcached-mailcow postfix-tlspol-mailcow dockerapi-mailcow php-fpm-mailcow sogo-mailcow rspamd-mailcow dovecot-mailcow postfix-mailcow nginx-mailcow
```

Use sempre essa lista: um `up` sem ela ligaria também antivírus e watchdog. O `netfilter` aqui é um contêiner inerte.

## Testes

| Comando | O que confere |
|---|---|
| `python3 teste/povoar.py ana` | Enche a caixa da Ana (só se estiver vazia) |
| `python3 teste/integracao.py` | Servidor contra o mailcow de teste. **Apaga tudo da caixa bruno@empresa-a.test** |
| `python3 teste/filtros.py` | Busca, filtros (com entregas reais) e modo individual. **Apaga tudo da caixa dora@empresa-a.test** |
| `python3 teste/desempenho.py` | Primeira carga e tempo das consultas (caixa `carga`) |
| `teste/navegador.mjs` | Interface no Playwright, em contêiner (antes: `povoar.py hostil` e `filtros.py`) |

A senha das contas de teste está em `dados/senha-contas-teste`.

## Antes de ir para produção

- **fail2ban do mailcow:** todos os logins chegam do IP do Hmail. Libere esse IP em *Configuração > Fail2ban > Lista de permissões*, senão poucos erros de senha bloqueiam todo mundo. O Hmail tem o próprio limite: 8 erros por conta e 20 por IP a cada 15 minutos.
- **Proxy reverso:** informe a rede dele em `HMAIL_PROXIES_CONFIAVEIS` (ex.: `172.18.0.0/16`), para o limite valer por pessoa, e não por proxy.
- Retire as opções `*_CERTIFICADO_INSEGURO` e `HMAIL_COOKIE_SEGURO: "nao"`.
- O Hmail precisa alcançar a porta 4190 (filtros) do Dovecot. O endereço sai de `HMAIL_IMAP`; para outro, use `HMAIL_SIEVE`.
- DNS e certificado HTTPS para cada `webmail.dominio`.
- Cota: cada marcador a mais conta o tamanho da mensagem de novo.

## Limites conhecidos

- A `go-imap` v2 ainda é beta; a versão está travada no `go.mod`.
- A busca não lê o conteúdo dos anexos, só os nomes.
- Se uma pasta for apagada e recriada com o mesmo nome, o índice de texto do mailcow pode ignorar parte das mensagens dela. `doveadm fts rescan -u CAIXA` resolve.
- Ainda não dá para renomear ou apagar marcadores pelo Hmail.
- O Desfazer de uma exclusão recoloca a conversa na entrada com os marcadores em todas as mensagens dela.

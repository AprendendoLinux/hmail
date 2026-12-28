# Hmail

Webmail próprio para o mailcow, com a organização e os hábitos do Gmail. Roda em um contêiner separado e conversa com o mailcow só por protocolos padrão (IMAP, SMTP, ManageSieve e CardDAV), sem mudar nada nele.

**Versão 0.4.0 (em desenvolvimento).**

![Caixa de entrada](imagens/entrada.png)

![Escrever](imagens/escrever.png)

![Responder na conversa](imagens/responder.png)

![Tema escuro](imagens/escuro.png)

![Perfil](imagens/perfil.png)

## Como funciona

| Parte | Onde | O que faz |
|---|---|---|
| Servidor | `servidor/` (Go) | Login por domínio, sincronização, ações, envio, contatos e proxy de imagens |
| Filtros | mailcow (Sieve) | Regras de cada pessoa, guardadas e executadas pelo próprio mailcow |
| Interface | `interface/` (React + TypeScript) | Tudo o que a pessoa vê; vai embutida no servidor |
| Índice | MySQL | Cabeçalhos, conversas, cores dos marcadores e perfis (nome, foto, assinaturas, e-mail de segurança) e a fila de envios programados. Se for apagado, as mensagens são refeitas a partir do mailcow; cores, perfis e a fila se perdem |

- **Marcador = pasta IMAP.** Uma mensagem com dois marcadores tem cópia em duas pastas; o Hmail mostra uma só e mantém lida, estrela e exclusão iguais em todas. Aparece também no Outlook e no celular.
- **Nada se perde ao arquivar:** a última cópia nunca é apagada, vai para `Archive`. Antes de apagar uma cópia, o Hmail confere no servidor se existe outra.
- **Tempo real:** o Dovecot avisa as mudanças de todas as pastas (NOTIFY), e o Hmail refaz a assinatura a cada atividade, porque o Dovecot para de avisar quando troca o diário do índice; uma ronda (a cada 20 s com alguém usando) cobre avisos perdidos e religa conexões que congelaram.
- **Conversas ou mensagens individuais:** cada pessoa escolhe em *Configurações > Geral*.
- **Senha:** fica cifrada na sessão com uma chave que depende do cookie do navegador e do `HMAIL_SEGREDO`.
- **E-mail em HTML é tratado como hostil:** limpeza (DOMPurify), quadro sem scripts e CSP. Imagens de fora só com permissão e sempre pelo proxy do Hmail.

## Escrever

- Janela no canto (até três lado a lado, minimizar, tela cheia), resposta dentro da conversa, encaminhar com anexos, formatação, links, emojis, imagens no texto, assinaturas e sugestões de destinatários.
- **Rascunhos** são gravados sozinhos na pasta de rascunhos do mailcow e podem ser continuados no Outlook ou no celular, e vice-versa.
- **Cancelar envio:** a mensagem espera de 5 a 30 segundos (a pessoa escolhe) antes de sair. Se o contêiner parar nesse intervalo, ele envia o que está pendente antes de desligar; por isso o `stop_grace_period: 50s` do compose.
- **Se o servidor recusar**, a mensagem volta para os rascunhos e a pessoa vê o motivo em português.
- **Programar envio:** na seta ao lado de Enviar. A mensagem fica em *Programados* (pasta `Envios programados` do mailcow) e sai na hora marcada, mesmo com o Hmail fechado no navegador. Para isso a senha fica cifrada no banco com o `HMAIL_SEGREDO` até o envio, e é apagada em seguida. Se a senha mudar antes, a mensagem volta para os rascunhos com um aviso.
- **Remetente (De):** cada pessoa cadastra em *Configurações > Perfil* os outros endereços que pode usar. Quem decide se pode é o Postfix: no apelido do mailcow, marque a permissão de enviar como ele.
- Anexos: até 25 MB por mensagem.
- O envio usa a conta da própria pessoa (`HMAIL_SMTP`, porta 465 ou 587). O padrão é o servidor de `HMAIL_IMAP` na porta 465.

## Perfil, tema e atalhos

- **Perfil** (*Configurações > Perfil*, ou pela foto no topo): foto, nome, endereços de envio, senha, e-mail de segurança e aparelhos conectados. A foto aparece para quem usa este Hmail; não vai junto no e-mail.
- **Esqueceu a senha?** O código vai para o e-mail de segurança confirmado pela pessoa e vale por 15 minutos.
- **Trocar a senha** muda a senha da caixa no mailcow. O Dovecot guarda a senha antiga por até 5 minutos: o Hmail já a recusa na hora, mas o Outlook e o celular ainda podem entrar com ela nesse intervalo.
- **Tema** claro, escuro ou automático. Um e-mail que traz cores próprias continua sobre fundo branco.
- **Atalhos** iguais aos do Gmail, desligados até a pessoa ativar em *Configurações > Geral*.
- **Imprimir** a conversa inteira ou uma mensagem só.

Para ligar a troca e a recuperação de senha:

1. No mailcow, em *Sistema > Configuração > Acesso à API*, crie uma chave de **leitura e escrita** e libere o IP do Hmail. Preencha `HMAIL_MAILCOW_API` e `HMAIL_MAILCOW_API_CHAVE`. Essa chave administra o mailcow inteiro: guarde-a como uma senha de administrador.
2. Crie uma caixa só para avisos (ex.: `avisos@...`) e preencha `HMAIL_AVISOS_EMAIL` e `HMAIL_AVISOS_SENHA`.

Sem a API, somem a troca de senha e as sugestões de apelidos; sem a caixa de avisos, some a recuperação. O resto funciona igual.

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
| `python3 teste/escrever.py` | Escrever, responder, anexos, rascunhos, envio e marcadores. **Apaga tudo de elis@empresa-a.test e fabio@empresa-b.test** |
| `teste/escrever.mjs MOTOR [partes]` | O mesmo pela interface, em `chromium`, `firefox` ou `webkit` (Safari). Partes: `enviar,responder,avisos,celular` |
| `python3 teste/perfil.py PARTE` | `programado`, `remetentes`, `conta` (perfil, senha, recuperação) e `reinicio` (reinicia o `hmail-dev`; rode sozinho). Usa elis, lia, joel e avisos |
| `teste/perfil.mjs MOTOR [partes]` | Envio programado, impressão, remetente, tema, atalhos e perfil pela interface. Partes: `programar,extras,perfil,celular` |
| `python3 teste/desempenho.py` | Primeira carga e tempo das consultas (caixa `carga`) |
| `teste/navegador.mjs` | Interface no Playwright, em contêiner (antes: `povoar.py hostil` e `filtros.py`) |

A senha das contas de teste está em `dados/senha-contas-teste`.

## Publicar uma versão

Ao receber uma tag `vX.Y.Z`, o GitHub Actions testa, publica `ghcr.io/aprendendolinux/hmail:X.Y.Z` e cria a release (texto em `notas/vX.Y.Z.md`). A versão do código precisa ser a mesma da tag. Em produção, atualize o número da imagem na stack, pelo Portainer.

O compose de produção é o `docker-compose.producao.yml`. Ele não tem senhas: cada segredo pode vir de um arquivo, com o nome da variável terminado em `_ARQUIVO` (ex.: `HMAIL_SEGREDO_ARQUIVO`).

## Antes de ir para produção

- **Bloqueio do mailcow (netfilter):** todos os logins chegam com o IP do Hmail. No mesmo servidor, o IP é privado e o mailcow o ignora. Em servidores separados, libere o IP do Hmail em *Configuração > Fail2ban > Lista de permissões*, senão poucos erros de senha bloqueiam todo mundo. O Hmail tem o próprio limite: 8 erros por conta e 20 por IP a cada 15 minutos.
- **Proxy reverso:** informe a rede dele em `HMAIL_PROXIES_CONFIAVEIS` (ex.: `172.18.0.0/16`), para o limite valer por pessoa, e não por proxy.
- Retire as opções `*_CERTIFICADO_INSEGURO` e `HMAIL_COOKIE_SEGURO: "nao"`.
- O Hmail precisa alcançar as portas 465 (envio) do Postfix e 4190 (filtros) do Dovecot. O endereço sai de `HMAIL_IMAP`; para outro, use `HMAIL_SIEVE`.
- DNS e certificado HTTPS para cada `webmail.dominio`.
- Cota: cada marcador a mais conta o tamanho da mensagem de novo.

## Limites conhecidos

- A `go-imap` v2 ainda é beta; a versão está travada no `go.mod`.
- A busca não lê o conteúdo dos anexos, só os nomes.
- Se uma pasta for apagada e recriada com o mesmo nome, o índice de texto do mailcow pode ignorar parte das mensagens dela. `doveadm fts rescan -u CAIXA` resolve.
- Não há modo confidencial, Google Drive nem recursos de IA.
- As configurações do servidor (IMAP, SMTP, domínios) ficam no compose; ainda não há painel do administrador.
- O Desfazer de uma exclusão recoloca a conversa na entrada com os marcadores em todas as mensagens dela.

<p align="right">
  <img src="site/publico/img/br.svg" width="28" height="20" alt=""> <b>Português</b>
  &nbsp;|&nbsp;
  <a href="README.en.md"><img src="site/publico/img/us.svg" width="28" height="20" alt=""> English</a>
  &nbsp;|&nbsp;
  <a href="README.de.md"><img src="site/publico/img/de.svg" width="28" height="20" alt=""> Deutsch</a>
</p>

# Hmail

Um webmail novo, desenhado para o mailcow. Roda em um contêiner separado e conversa com o mailcow só por protocolos padrão (IMAP, SMTP, ManageSieve, CardDAV e CalDAV), sem mudar nada nele.

**Versão 0.29.0.** Gratuito e de código aberto, com licença [MIT](LICENSE). Apresentação, manual de uso e de instalação: <https://hmail.henrique.tec.br>

> [!IMPORTANT]
> **Encontrou um problema ou tem uma ideia?** Escreva no mural do site: **<https://hmail.henrique.tec.br/mural/>**
>
> Os relatos são recebidos só por lá. Não precisa de conta: basta o seu nome e um e-mail. As issues do GitHub estão desligadas, e o projeto não recebe pull requests.

**[Experimente a demonstração](https://hmail.henrique.tec.br/demo)**, sem cadastro: uma caixa só sua, com dados fictícios. Ela roda no seu navegador, e nada do que você escrever é enviado.

![Caixa de entrada](site/publico/img/entrada.webp)

![Escrever](site/publico/img/escrever.webp)

![Conversa com anexo](site/publico/img/conversa.webp)

![Tema escuro](site/publico/img/tema-escuro.webp)

![Agenda](site/publico/img/agenda.webp)

![Tarefas](site/publico/img/tarefas.webp)

![Notas](site/publico/img/notas.webp)

![Segurança](site/publico/img/seguranca.webp)

![Painel do administrador](site/publico/img/painel-servidor.webp)

## Como funciona

| Parte | Onde | O que faz |
|---|---|---|
| Servidor | `servidor/` (Go) | Login por domínio, sincronização, ações, envio, contatos e proxy de imagens |
| Filtros | mailcow (Sieve) | Regras de cada pessoa, guardadas e executadas pelo próprio mailcow |
| Interface | `interface/` (React + TypeScript) | Tudo o que a pessoa vê; vai embutida no servidor |
| Índice | MySQL 8 ou MariaDB 10.11 | Cabeçalhos, conversas, cores dos marcadores e perfis (nome, foto, assinaturas, e-mail de segurança), a verificação em duas etapas e as chaves de acesso, as notas, a fila de envios programados e os ajustes do painel. Se for apagado, as mensagens são refeitas a partir do mailcow; o resto se perde |

- **Marcador = pasta IMAP.** Uma mensagem com dois marcadores tem cópia em duas pastas; o Hmail mostra uma só e mantém lida, estrela e exclusão iguais em todas. Aparece também no Outlook e no celular.
- **Nada se perde ao arquivar:** a última cópia nunca é apagada, vai para `Archive`. Antes de apagar uma cópia, o Hmail confere no servidor se existe outra.
- **Tempo real:** o Dovecot avisa as mudanças de todas as pastas (NOTIFY), e o Hmail refaz a assinatura a cada atividade, porque o Dovecot para de avisar quando troca o diário do índice; uma ronda (a cada 20 s com alguém usando) cobre avisos perdidos e religa conexões que congelaram.
- **Aviso de mensagem nova:** cada pessoa liga a notificação na área de trabalho e o som em *Configurações > Geral*, em cada navegador. Funciona com o Hmail aberto em alguma aba e exige HTTPS.
- **Conversas ou mensagens individuais:** cada pessoa escolhe em *Configurações > Geral* ou nas Configurações Rápidas.
- **Configurações Rápidas (engrenagem):** densidade, tema, tipo de Caixa de entrada (padrão, importantes, não lidas ou com estrela primeiro, caixa prioritária e várias caixas), painel de leitura à direita ou abaixo e visualização de conversas.
- **Importância:** regra simples, sem inteligência artificial. É importante o que vem de alguém para quem a pessoa já escreveu ou de uma conversa em que ela participa, menos listas e avisos automáticos. Marcar ou desmarcar vale também para as próximas daquele remetente. Fica só no Hmail (tabelas `importancia` e `importancia_de`), não aparece no Outlook.
- **Senha:** fica cifrada na sessão com uma chave que depende do cookie do navegador e do `HMAIL_SEGREDO`.
- **E-mail em HTML é tratado como hostil:** limpeza (DOMPurify), quadro sem scripts e CSP. Imagens de fora só com permissão e sempre pelo proxy do Hmail.

## Idioma

O Hmail abre no idioma do navegador: português do Brasil, inglês ou alemão, e inglês para quem usa outra língua. Cada pessoa pode escolher um em *Configurações > Geral*, e a escolha acompanha a conta. Os e-mails que o Hmail manda (códigos, links e avisos) seguem o mesmo idioma. O registro (log) do servidor é só em português.

Os textos da interface ficam em português no código, dentro de `tr()`, e as traduções, em `interface/src/en.ts` e `interface/src/de.ts`. Ao acrescentar um texto, acrescente as duas: `node teste/idiomas.mjs` aponta o que falta.

## Painel do administrador

Fica em `/admin`, em qualquer endereço do Hmail, com contas próprias (separadas das caixas de e-mail).

- **Primeiro acesso:** o painel pede um código que só aparece no registro (log) do contêiner. No Portainer: contêiner `hmail` > *Logs*. Ele muda a cada reinício e deixa de valer quando o primeiro administrador é criado.
- **O que se configura:** domínios e o endereço de webmail de cada um, servidor de e-mail (IMAP, SMTP, filtros e contatos), API do mailcow, o remetente dos e-mails de recuperação e outros administradores. Cada item tem um botão para testar antes de salvar, e o que é salvo vale na hora, sem reiniciar.
- **Contas:** mostra quem usa o Hmail e quem ativou a verificação em duas etapas, desconecta uma conta de todos os aparelhos e, com *Desativar proteção*, tira a verificação ou as chaves de acesso de uma pessoa, por exemplo de quem ficou sem o celular e sem os códigos. Caixas e cotas continuam no mailcow.
- **Meu perfil:** cada administrador tem nome, sobrenome, foto e, se quiser, um e-mail de recuperação. Ali também ficam a verificação em duas etapas, as chaves de acesso e a senha do painel, separadas das da caixa de e-mail.
- **Administradores:** um administrador pode desativar a proteção de outro. Criar, remover e desativar pedem a senha de novo se a última prova tiver mais de 15 minutos.
- **O painel vale mais que o compose.** As variáveis `HMAIL_*` são o ponto de partida; depois do primeiro *Salvar*, mudar IMAP ou domínios no compose não tem efeito. A *Visão geral* mostra de onde vem a configuração, com os botões para guardar no painel o que veio do compose e para voltar a ele.
- **Tirar os ajustes do compose:** clique em *Guardar no painel* (ou rode `docker exec hmail /hmail guardar-ajustes`, que lista as variáveis que já podem sair) e só depois apague as linhas.
- **Segredos:** a chave da API e a senha da caixa de envio ficam cifradas no banco com o `HMAIL_SEGREDO` e nunca voltam para a tela. Se o `HMAIL_SEGREDO` mudar, o Hmail não inicia até o antigo voltar ou a linha da tabela `ajustes` ser apagada.
- **Perdeu a senha do painel?** Clique em *Esqueceu a senha?* na entrada do painel, se você cadastrou um e-mail de recuperação. Sem ele, rode `docker exec hmail /hmail esquecer-admins` e abra `/admin`: um código novo aparece no registro. A lista de administradores recomeça, com os perfis e as proteções deles; os ajustes não mudam.

Só ficam no compose: os dados do banco (`DBSERVER`, `DBPORT`, `DBNAME`, `DBUSER` e `DBPASSWD`), `HMAIL_SEGREDO`, `HMAIL_ESCUTA` e `HMAIL_COOKIE_SEGURO`. A forma antiga dos dados do banco, `HMAIL_BANCO_DSN`, continua valendo.

## Anexos

- Cada anexo tem um cartão com a miniatura da primeira página. Clicar nele, ou na ficha da lista, abre o visualizador em tela cheia: páginas, zoom, busca no PDF, impressão e as setas para passar de um anexo a outro.
- Clicar numa imagem do corpo da mensagem também a abre no visualizador, a não ser que ela seja um link.
- Mostra PDF (inclusive com senha), imagens, Word (`.docx`), Excel (`.xlsx`), CSV, textos, vídeo e áudio. Os outros tipos oferecem o download.
- Tudo é aberto no navegador da pessoa; nenhum arquivo vai para serviços de fora. Scripts dentro de PDF, HTML, SVG ou documentos não rodam.
- O Hmail não procura vírus: isso é com o servidor de e-mail.

## Escrever

- Janela no canto (até três lado a lado, minimizar, tela cheia), resposta dentro da conversa, encaminhar com anexos, formatação, links, emojis, imagens no texto, assinaturas e sugestões de destinatários.
- **Rascunhos** são gravados sozinhos na pasta de rascunhos do mailcow e podem ser continuados no Outlook ou no celular, e vice-versa.
- **Cancelar envio:** a mensagem espera de 5 a 30 segundos (a pessoa escolhe, ou desativa e ela sai na hora) antes de sair. Se o contêiner parar nesse intervalo, ele envia o que está pendente antes de desligar; por isso o `stop_grace_period: 50s` do compose.
- **Já respondi?** Na lista sem conversas agrupadas, uma seta antes do nome mostra o que a pessoa já respondeu, e outra, o que encaminhou. Vale também para o que foi respondido no Outlook ou no celular.
- **Enviar e arquivar:** botão opcional nas respostas, que também tira a conversa da Caixa de entrada.
- **Contatos ao lado dos e-mails:** quem participa da conversa aberta, os dados e as mensagens recentes de cada pessoa. Dali dá para escrever, criar um evento, editar ou guardar o contato.
- **Outros contatos:** quem recebe uma mensagem pela primeira vez é guardado (tabela `outros_contatos`) e passa a ser sugerido. Cada pessoa pode desligar isso, e excluir ou promover quem quiser na tela de contatos.
- **Resposta automática de férias:** em *Configurações > Geral*, com primeiro e último dia. Quem responde é o mailcow, no máximo uma vez a cada 4 dias para cada pessoa; listas e spam não recebem.
- **Se o servidor recusar**, a mensagem volta para os rascunhos e a pessoa vê o motivo em português.
- **Programar envio:** na seta ao lado de Enviar. A mensagem fica em *Programados* (pasta `Envios programados` do mailcow) e sai na hora marcada, mesmo com o Hmail fechado no navegador. Para isso a senha fica cifrada no banco com o `HMAIL_SEGREDO` até o envio, e é apagada em seguida. Se a senha mudar antes, a mensagem volta para os rascunhos com um aviso.
- **Remetente (De):** cada pessoa cadastra em *Configurações > Perfil* os outros endereços que pode usar. Quem decide se pode é o Postfix: no apelido do mailcow, marque a permissão de enviar como ele.
- Anexos: até 25 MB por mensagem.
- O envio usa a conta da própria pessoa, na porta 465 ou 587.

## Agenda

- **É a agenda do mailcow.** Os eventos, as tarefas e as cores ficam no SOGo (CalDAV): o que muda no Hmail aparece no celular, no Outlook e no SOGo, e vice-versa. Cada caixa precisa do acesso DAV.
- **Visualizações:** dia, 4 dias, semana, mês, ano e programação, com pesquisa, várias agendas, cores, aniversários dos contatos e feriados (do Brasil, dos Estados Unidos ou da Alemanha, conforme o idioma). A agenda do dia também abre ao lado dos e-mails.
- **Eventos:** arrastar para criar, mudar e esticar; repetições (só este, este e os seguintes, todos), fuso horário, local, link da reunião e lembretes. *Mais opções* abre o evento em tela cheia, com descrição formatada e a aba *Encontrar um horário*.
- **Convites:** os convidados recebem um e-mail que os programas de agenda reconhecem, e as respostas entram no evento. Num convite recebido, *Sim*, *Talvez* e *Não* ficam na própria mensagem. Entre contas do mesmo mailcow, dá para ver os horários ocupados dos convidados. Sem *Ver lista de convidados*, um convidado não vê os outros no Hmail nem no convite; no SOGo e no celular, os colegas do mesmo mailcow ainda veem.
- **Agendas de fora:** pelo endereço iCal (`.ics`), só para ver. O endereço fica cifrado no banco.
- **Lembretes:** na tela, com o Hmail aberto em alguma aba; por e-mail, sempre (quem manda é o mailcow, e só vale o primeiro de cada evento).
- **Tarefas em tela cheia:** várias listas lado a lado, com subtarefas, estrela, prazo, repetição, impressão e atalhos do teclado. Arraste para mudar a ordem ou a lista. Ao lado dos e-mails, a tarefa é escrita na própria lista, e <kbd>Enter</kbd> já abre a próxima. Ela também pode nascer de um e-mail. As que têm data aparecem na agenda. No celular e no SOGo, cada lista aparece como uma agenda; o prazo só aparece no Hmail.
- **Páginas de agendamento:** um link em que qualquer pessoa marca um horário livre, sem conta. Ela confirma com um código mandado ao e-mail dela e recebe um link para remarcar ou cancelar. O que está ocupado na agenda não é oferecido, e ninguém vê com o quê.
  - Os horários entram na agenda *Agendamentos*, que o Hmail cria e compartilha só com a caixa que manda os códigos dele. A agenda principal não é compartilhada, e nenhuma senha é guardada. Ao desativar a última página, o compartilhamento acaba.
  - Precisa do remetente definido no painel. Se a caixa dele foi criada pelo Hmail, o acesso DAV é ligado sozinho; se não, ligue no mailcow.
  - Os dados de quem marcou são apagados do Hmail 90 dias depois do horário. O evento fica na agenda.

## Notas

- **No painel ou em tela cheia:** texto formatado, listas com itens dentro de itens, cores, fundos, imagens, desenhos, marcadores próprios, fixar, arquivar, pesquisa com filtros e atalhos do teclado. Cada nota é gravada enquanto se escreve.
- **Onde ficam:** no MySQL do Hmail, porque o mailcow não tem onde guardar notas. Entram na cópia do banco e não aparecem em outros programas.
- **Lembretes:** são tarefas do mailcow (CalDAV), então aparecem também na agenda e no celular.
- **Compartilhar:** só entre contas dos domínios que o Hmail atende. Quem recebe pode mudar a nota; cor, marcadores, lembrete e arquivo são de cada um. Mudanças feitas ao mesmo tempo em itens diferentes de uma lista são somadas. Cada pessoa pode recusar notas dos outros.
- **Imagens:** são refeitas no servidor ao chegar e só abrem para quem participa da nota. Até 20 por nota e 300 MB por conta.
- **Voltar atrás:** as últimas 50 versões de cada nota. A lixeira apaga de vez depois de 7 dias.

## Segurança da conta

Cada pessoa cuida da sua em *Configurações > Segurança*. Mexer ali pede a senha de novo se a última prova tiver mais de 15 minutos.

- **Verificação em duas etapas:** um código de 6 números de qualquer aplicativo autenticador (TOTP), com dez códigos de recuperação de uso único. Cada código do aplicativo também vale uma vez só. Cinco erros fazem recomeçar pela senha, e há um limite de dez erros por conta a cada 15 minutos.
- **Aparelhos de confiança:** quem marcar a opção não digita o código naquele navegador por 30 dias. Trocar a senha ou desconectar um aparelho tira a confiança de todos.
- **Chaves de acesso (passkeys):** entram com um clique e valem pelas duas etapas, porque a chave sempre confere quem é a pessoa. Precisam de HTTPS e só funcionam no endereço em que foram criadas.
- **O que fica guardado por causa das chaves:** o mailcow só abre a caixa com a senha, e quem entra com a chave não a digita. Por isso, enquanto a pessoa tiver alguma chave de acesso, a senha da caixa fica cifrada no banco com o `HMAIL_SEGREDO`. Ela é apagada quando a última chave é removida. Quem tiver o banco **e** o segredo consegue lê-la: guarde os dois em lugares separados.
- **Lembrete:** quem não ativou a verificação vê um cartão na Caixa de entrada, uma vez por semana.
- **Só vale para o Hmail.** O Outlook, o celular e os outros programas continuam entrando no mailcow só com a senha.
- **Se o `HMAIL_SEGREDO` mudar,** os aplicativos, os códigos de recuperação e as chaves de acesso deixam de funcionar. O administrador libera cada pessoa em *Contas > Desativar proteção*.

## Perfil, tema e atalhos

- **Perfil** (*Configurações > Perfil*, ou pela foto no topo): foto, nome e endereços de envio. A senha, o e-mail de segurança e os aparelhos conectados ficam em *Configurações > Segurança*. A foto aparece para quem usa este Hmail; não vai junto no e-mail.
- **E-mail de segurança:** o endereço de outra conta, confirmado com um código. Fica no campo de recuperação do próprio mailcow (`pw_recovery_email`), que é quem manda: o que for cadastrado ou mudado lá vale aqui, e vice-versa.
- **Esqueceu a senha?** A pessoa digita o e-mail de segurança e recebe nele um link e um código para criar outra senha. Se várias contas usam o mesmo endereço, chega uma mensagem para cada uma. Valem por 15 minutos e uma vez só. Se nenhuma conta cadastrou aquele endereço, a tela avisa. Isso permite descobrir se um endereço é o de segurança de alguém; em troca, cada IP só faz 10 pedidos por hora.
- **Trocar a senha** muda a senha da caixa no mailcow. O Dovecot guarda a senha antiga por até 5 minutos: o Hmail já a recusa na hora, mas o Outlook e o celular ainda podem entrar com ela nesse intervalo.
- **Temas:** padrão, escuro, automático, 16 cores, 14 desenhos (cinco mudam com a hora), 13 fotos e até 10 fotos da própria pessoa, com plano de fundo do texto, vinheta e desfoque. No escuro, a mensagem e a janela de escrever continuam claras.
- Os desenhos são próprios, feitos por `ferramentas/temas.py` (e `ferramentas/miniaturas.mjs`); as fotos são CC0 ou de domínio público ([créditos](interface/public/temas/CREDITOS.txt)).
- **Atalhos** do teclado, desligados até a pessoa ativar em *Configurações > Geral*.
- **Imprimir** a conversa inteira ou uma mensagem só.

Para ligar a troca e a recuperação de senha, no painel, em *Senhas*:

1. No mailcow, em *Sistema > Configuração > Acesso à API*, crie uma chave de **leitura e escrita** e libere o IP do Hmail (se não souber qual é, o botão *Testar* mostra). Essa chave administra o mailcow inteiro: guarde-a como uma senha de administrador.
2. Em *Remetente dos e-mails de recuperação*, escolha o endereço e salve. Pode ser qualquer um, mesmo que não exista como caixa, como o `noreply@` do próprio mailcow. O Hmail cria no mailcow uma caixa que só envia, com uma senha que só ele conhece, e a libera para usar esse endereço.
3. A página do próprio mailcow também tem um “Esqueceu a senha?”, com um e-mail à parte. A opção *Usar também na recuperação de senha do mailcow* grava lá o mesmo remetente e, com *Com a identidade visual do Hmail*, a carta no idioma em que o painel está aberto, com o logotipo e no tema claro, escuro ou automático. O que estava em *Sistema > Configuração > Opções > Configurações de senha* é substituído, sem volta: a API do mailcow só deixa gravar essa parte, não ler. O painel avisa antes.

Os e-mails que o Hmail manda (códigos, links e avisos) seguem o tema que cada pessoa escolheu em *Configurações > Temas*. O logotipo vem do primeiro endereço de webmail cadastrado.

O domínio do remetente precisa de SPF que autorize o servidor do mailcow; o painel avisa se não houver.

Quem prefere uma caixa própria pode informá-la em `HMAIL_AVISOS_EMAIL` e `HMAIL_AVISOS_SENHA`.

Sem a API, somem a troca de senha e as sugestões de apelidos; sem o remetente, some a recuperação. O resto funciona igual.

## Busca e filtros

A busca entende operadores em português, inglês ou alemão: `de:`, `para:`, `cc:`, `assunto:`, `tem:anexo` (ou `pdf`, `planilha`, `documento`, `imagem`, `vídeo`, `zip`), `arquivo:`, `maior:5M`, `menor:`, `depois:2026/12/01`, `antes:`, `mais_novo_que:7d`, `mais_antigo_que:`, `em:`, `marcador:`, `está:não-lida`, `lista:`, `"frase"`, `-excluir`, `OR`, `( )` e `{ }`. Cabeçalhos, nomes de anexos e o começo do texto vêm do índice; o resto do texto vem da busca do próprio mailcow. As sugestões que aparecem a cada letra usam só o índice, para responder na hora.

Cada pasta e marcador, menos a Caixa de entrada, tem os filtros acima da lista (pessoa, período, tipo de anexo e não lidas), e a caixa de pesquisa mostra onde a pessoa está, como `em:enviados`.

Se uma pasta for apagada e recriada com o mesmo nome, mesmo por outro programa, o Hmail confere se a busca por texto do mailcow acha todas as mensagens dela e conserta as que ficaram de fora.

Um filtro é uma busca mais o que fazer com as mensagens que chegarem. Ele vira um script Sieve chamado `hmail` na caixa da pessoa:

- Funciona com o Hmail fechado e vale para o Outlook e o celular.
- **Encaminhamento:** em *Configurações > Encaminhamento*, a pessoa manda uma cópia de tudo o que chega para outro endereço e escolhe o que fazer com a que fica: manter na entrada, marcar como lida, arquivar ou excluir. A opção *Não encaminhar mensagens marcadas como spam* vem marcada.
- **Encaminhar só para quem confirmou:** cada endereço, no encaminhamento ou em um filtro, precisa ser confirmado com um código mandado a ele. Pedir o código exige a senha se a última prova tiver mais de 15 minutos. Filtros antigos que já encaminhavam continuam valendo. O código sai pelo remetente dos e-mails de recuperação, definido no painel, em *Senhas*.
- **Aviso:** ao começar a encaminhar, a pessoa recebe um e-mail, e uma faixa aparece no alto da tela por 7 dias. O encaminhamento feito no SOGo não passa por essa confirmação; a tela mostra para onde ele vai.
- O script que já estava ativo (férias e regras do SOGo) é incluído, não substituído. Se a pessoa salvar preferências no SOGo, ele toma o lugar do Hmail, e **os filtros param até ela abrir o Hmail de novo**.
- **Trazer do SOGo:** em Configurações > Filtros, um botão passa para o Hmail as férias, o encaminhamento e os filtros do SOGo. A pessoa vê antes o que vem e o que fica. O script `sogo` não é alterado: o Hmail inclui uma cópia dele sem o que já veio (`hmail-resto`), e dá para desfazer.
- Spam continua indo para o Spam, a não ser que o filtro diga "Nunca enviar para o spam".
- Apagar todos os filtros remove o script e deixa tudo como era antes.

## Login por domínio

Cada endereço de webmail é ligado a um domínio, no painel ou em `HMAIL_DOMINIOS` (`webmail.dominio1.com.br=dominio1.com.br|Nome da Empresa`). Em `webmail.dominio1.com.br`, `usuario1` entra como `usuario1@dominio1.com.br`. Endereço não cadastrado é recusado.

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
| `python3 teste/mural.py`, `node teste/mural.mjs` | O mural do site: código por e-mail, aprovação, avisos, limites e a página nos navegadores |
| `python3 teste/povoar.py ana` | Enche a caixa da Ana (só se estiver vazia) |
| `python3 teste/integracao.py` | Servidor contra o mailcow de teste. **Apaga tudo da caixa bruno@empresa-a.test** |
| `python3 teste/filtros.py` | Busca, filtros (com entregas reais) e modo individual. **Apaga tudo da caixa dora@empresa-a.test** |
| `python3 teste/pesquisa.py` | Sugestões a cada letra e pesquisas recentes (caixa da Ana) |
| `teste/pesquisa.mjs MOTOR [partes]` | O mesmo pela interface. Partes: `mesa,resultados,celular` |
| `python3 teste/anexos.py` | Entrega na caixa da Ana mensagens com vários tipos de anexo, inclusive hostis, e confere como o servidor os entrega |
| `teste/anexos.mjs MOTOR [partes]` | Miniaturas e visualizador. Partes: `pdf,outros,hostis,celular` (antes: `anexos.py`) |
| `python3 teste/original.py` | Prepara as mensagens de "Mostrar original" na caixa da Ana |
| `teste/original.mjs MOTOR [partes]` | "Mostrar original" (quadro, SPF, DKIM e DMARC, copiar, baixar) e desativar o desfazer envio. Partes: `pagina,casos,grande,celular,desfazer` |
| `python3 teste/imagens.py` | Prepara as mensagens com imagem de fora na caixa da Ana |
| `teste/imagens.mjs MOTOR [partes]` | Imagens de fora e imagem no texto (tamanho, alças, texto alternativo). Partes: `fora,texto,resposta,assinatura,celular` |
| `python3 teste/escrever.py` | Escrever, responder, anexos, rascunhos, envio e marcadores. **Apaga tudo de elis@empresa-a.test e fabio@empresa-b.test** |
| `teste/escrever.mjs MOTOR [partes]` | O mesmo pela interface, em `chromium`, `firefox` ou `webkit` (Safari). Partes: `enviar,responder,avisos,celular` |
| `python3 teste/respondida.py` | A seta das respondidas e encaminhadas, inclusive nas mensagens de antes dela (`antes`, com a versão anterior no ar). Usa dora |
| `teste/respondida.mjs MOTOR` | O mesmo pela interface, no claro, no escuro e no celular |
| `python3 teste/descarte.py [vezes]` | Mensagem que vai ao spam ou à lixeira e volta no ato, por outro programa, não se perde. Usa dora |
| `python3 teste/perfil.py PARTE` | `programado`, `remetentes`, `conta` (perfil, senha, recuperação), `recuperar` (abusos da recuperação) e `reinicio`. As duas últimas reiniciam o `hmail-dev`; rode sozinhas. Usa elis, gil, hugo, lia, joel e avisos |
| `python3 teste/seguranca.py` | Verificação em duas etapas, códigos de recuperação, aparelhos de confiança e lembrete. Usa nina. Com `preparar`, cria as contas de `seguranca.mjs` |
| `teste/seguranca.mjs MOTOR [partes]` | O mesmo pela interface, mais as chaves de acesso, com um autenticador virtual no Chromium. Partes: `etapas,chaves,aparencia` |
| `python3 teste/painel.py` | Segurança, perfil e recuperação de senha dos administradores. Cria e apaga os próprios administradores. Usa nilo2 e nair2. `preparar` e `apagar` servem a `painel.mjs` |
| `teste/painel.mjs MOTOR [partes]` | O mesmo pela interface. Partes: `perfil,etapas,chaves,recuperar` |
| `teste/dicas.mjs MOTOR [0,1,2,3]` | Passa o mouse em todos os botões e confere que nenhuma dica sai da tela |
| `teste/janelas.mjs MOTOR` | Janelas de contato e de evento, em várias larguras: nada cria barra de rolagem ao passar o mouse ou digitar |
| `python3 teste/notas.py` | Notas: limpeza do texto, acesso, duas pessoas ao mesmo tempo, imagens, versões e lembretes. **Apaga as notas de bruno, dora e fabio.** Com `preparar`, só apaga |
| `python3 teste/indice.py` | Busca por texto em pastas apagadas, recriadas e renomeadas: o que o Hmail evita, o que conserta e o que não toca. **Usa e apaga a caixa fts@empresa-a.test** |
| `node teste/demo-site.mjs NAVEGADOR` | A demonstração do site (pasta `site/demo/`), que roda inteira no navegador. `teste/gravar_demonstracao.py` refaz os dados dela |
| `teste/notas.mjs MOTOR [partes]` | O mesmo pela interface (antes: `notas.py preparar`). Partes: `painel,tela,lista,mais,rede` |
| `teste/perfil.mjs MOTOR [partes]` | Envio programado, impressão, remetente, tema, atalhos e perfil pela interface. Partes: `programar,extras,perfil,celular` |
| `python3 teste/admin.py` | Painel e aviso de mensagem nova, com os ataques óbvios. **Recria os administradores do `hmail-dev`** e o reinicia; rode sozinho. Usa lia e avisos |
| `teste/admin.mjs MOTOR [partes]` | O painel, a notificação e o som pela interface. Partes: `painel,celular,notificacao`. O início do arquivo explica o código |
| `python3 teste/desempenho.py` | Primeira carga e tempo das consultas (caixa `carga`) |
| `python3 teste/caixa.py` | Seções da Caixa de entrada (nada se repete nem se perde), importância e preferências, com a Lia |
| `teste/caixa.mjs MOTOR [partes]` | Configurações Rápidas, tipos de caixa, painel de leitura e imagem que abre ao clicar. Partes: `rapidas,secoes,prioritaria,varias,direita,abaixo,imagem,celular` |
| `teste/temas.py` | Temas no servidor: o que é aceito, fotos próprias, limite e que ninguém vê a foto de outra pessoa |
| `teste/temas.mjs MOTOR [partes]` | Temas: escolha, foto própria, mensagem clara no escuro e contraste do menu em cada um. Partes: `escuro,escolher,foto,celular,leitura1,leitura2,leitura3` |
| `python3 teste/encaminhar.py` | Encaminhamento, com entregas reais: confirmação, spam, cópia, filtros, férias, SOGo e duas caixas encaminhando uma para a outra. **Apaga tudo de eva e igor.** Usa também hilda. Com `preparar`, deixa as duas prontas para `encaminhar.mjs` |
| `python3 teste/sogo.py` | Trazer do SOGo férias, encaminhamento e filtros, com entregas reais, salvar lá de novo e desfazer. **Apaga tudo de eva, igor e hilda.** Com `preparar`, deixa a eva pronta para `sogo.mjs` |
| `node teste/feriados.mjs` | Feriados da agenda em cada idioma, contra datas conhecidas. Não precisa do Hmail no ar |
| `teste/encaminhar.mjs MOTOR` | O mesmo pela interface |
| `python3 teste/opcoes.py` | Resposta de férias (com entregas reais), Outros contatos e tamanho da página. Usa gil, lia e elis |
| `teste/opcoes.mjs MOTOR [partes]` | O mesmo pela interface, mais Enviar e arquivar, marcar como lida, botões com texto e idioma. Partes: `opcoes,salvar,envio,ferias,marcadores,idioma,busca,celular` |
| `python3 teste/marcadores.py` | Onde cada marcador aparece: menu, lista de mensagens e outros programas (inscrição IMAP). Usa dora |
| `node teste/idiomas.mjs` | Todo texto da interface e toda mensagem do servidor têm tradução |
| `teste/site.mjs MOTOR [telas]` | O site nas duas línguas (antes: subir o site na porta 20002) |
| `teste/site-idioma.mjs MOTOR` | A língua da primeira visita e as bandeiras |
| `teste/navegador.mjs` | Interface no Playwright, em contêiner (antes: `povoar.py hostil` e `filtros.py`) |

A senha das contas de teste está em `dados/senha-contas-teste`.

## Site

Em `site/`: páginas estáticas em um nginx, em português, inglês (`site/publico/en/`) e alemão (`site/publico/de/`), com o topo e o rodapé em `site/partes/`. Para ver: `docker build -t hmail-site:dev -f site/Dockerfile . && docker run --rm -p 20002:8080 hmail-site:dev`.

- **Mural** (`/mural/`, `/en/feedback/` e `/de/feedback/`): a página é `site/publico/mural.js`, e o servidor, `servidor/mural` e `servidor/interno/mural`. Ele vai na imagem do site e roda em outro contêiner (`hmail-mural`, com `entrypoint: ["/mural"]`), com um banco só dele; as tabelas são criadas sozinhas. Nada aparece antes de ser aprovado por quem está em `MURAL_EQUIPE`, que entra na mesma página, com o código mandado ao e-mail.
- **Novidades** (`/novidades/`, `/en/news/` e `/de/neues/`): saem de `notas/*.md` ao montar a imagem. A data de cada versão fica em `notas/datas.txt`.
- Ao mudar algo em `site/` no ramo `main`, o GitHub Actions publica `ghcr.io/aprendendolinux/hmail-site:latest`. Em produção, atualize a stack `hmail-site` (`docker-compose.site.yml`) pelo Portainer.
- **Idioma:** a primeira visita abre na língua do navegador. Se não for nenhuma das três, vale o país informado pela Cloudflare. As bandeiras no topo trocam, e a escolha fica guardada. Ao mudar uma página, mude também as das outras línguas.
- As telas vêm de uma caixa de demonstração: `python3 teste/demonstracao.py PORTA` e depois `teste/fotos-site.mjs`. Para as telas em inglês ou alemão, `demonstracao.py PORTA en` (ou `de`) e `LINGUA=en` (ou `de`).
- Ao publicar uma versão, troque o número no rodapé, em `site/partes/`, e no manual de instalação. A publicação confere.

- O QR Code do Pix sai de `site/pix.py`, que explica como gerar de novo.

## Publicar uma versão

Ao receber uma tag `vX.Y.Z`, o GitHub Actions testa, publica `ghcr.io/aprendendolinux/hmail:X.Y.Z` e cria a release (texto em `notas/vX.Y.Z.md`). A versão do código precisa ser a mesma da tag. Em produção, atualize o número da imagem na stack, pelo Portainer.

O `docker-compose.producao.yml` é o modelo da stack de produção, com valores `TROQUE_*` no lugar das senhas. Quem preferir pode deixar cada senha em um arquivo, com o nome da variável terminado em `_ARQUIVO` (ex.: `HMAIL_SEGREDO_ARQUIVO`).

## Antes de ir para produção

- **Bloqueio do mailcow (netfilter):** todos os logins chegam com o IP do Hmail. No mesmo servidor, o IP é privado e o mailcow o ignora. Em servidores separados, libere o IP do Hmail em *Configuração > Fail2ban > Lista de permissões*, senão poucos erros de senha bloqueiam todo mundo. O Hmail tem o próprio limite: 8 erros por conta e 20 por IP a cada 15 minutos. Dá para mudar ou desligar em *Segurança*, no painel.
- **Proxy reverso e Cloudflare:** no painel, abra *Segurança* pelo endereço público, clique em *Detectar* e salve, para o limite valer por pessoa, e não por proxy. A lista de endereços da Cloudflare é pública: o Hmail a confere todo dia, sem chave de API. A variável `HMAIL_PROXIES_CONFIAVEIS` continua valendo enquanto nada for salvo no painel.
- Retire as opções `*_CERTIFICADO_INSEGURO` e `HMAIL_COOKIE_SEGURO: "nao"`.
- O Hmail precisa alcançar as portas 465 (envio) do Postfix e 4190 (filtros) do Dovecot. O painel tem um teste para cada um.
- **Contatos e agenda:** cada caixa precisa do acesso DAV ligado no mailcow (*E-mail > Mailboxes > Editar > Protocolos permitidos*, opção CalDAV/CardDAV). Sem ele, o e-mail funciona, mas os contatos e a agenda não.
- **API do mailcow:** ela só aceita os IPs liberados. Na produção, os contêineres chegam ao mailcow com o IP do gateway da rede deles.
- DNS e certificado HTTPS para cada `webmail.dominio`.
- Cota: cada marcador a mais conta o tamanho da mensagem de novo.

## Colaborar

- **Problemas, ideias e melhorias:** no [mural](https://hmail.henrique.tec.br/mural/). Tire endereços e nomes reais antes de escrever.
- **Código:** veja, clone, faça fork e mude à vontade. O projeto não recebe pull requests: se você quer algo no Hmail, conte no mural.
- **Falha de segurança:** não escreva no mural. Avise em particular por <https://henrique.tec.br>.
- **Doação:** Pix, pela chave `itau@henrique.tec.br`, Mercado Pago ou PayPal, em <https://hmail.henrique.tec.br/#doar>.

## Licença

[MIT](LICENSE). As fontes Outfit e Roboto têm a licença SIL Open Font 1.1 (textos em `site/publico/fontes/`), e os ícones Material Symbols, a Apache 2.0. O Hmail é um projeto independente, sem vínculo com a equipe do mailcow.

## Limites conhecidos

- A `go-imap` v2 ainda é beta; a versão está travada no `go.mod`.
- A busca não lê o conteúdo dos anexos, só os nomes.
- Não há recursos de IA.
- As notificações dependem de uma aba aberta e não aparecem no Android.
- O Desfazer de uma exclusão recoloca a conversa na entrada com os marcadores em todas as mensagens dela.

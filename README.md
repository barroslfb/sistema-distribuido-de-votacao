# Sistema Distribuído de Votação — Grupo 7

Projeto acadêmico da disciplina CIN0143. O sistema evoluiu em três etapas:

1. Comunicação direta entre clientes e servidor usando TCP e UDP.
2. Registro de votos por REST e distribuição de atualizações por RabbitMQ.
3. Interface web para administração, votação e apuração pública.

A interface web é a forma recomendada de demonstrar a Entrega 3. A
implementação legada TCP/UDP continua documentada ao final deste README.

## Arquitetura

O sistema web é composto por quatro partes:

- **Frontend (React, TypeScript e Vite):** apresenta as telas de administração,
  votação e apuração. No Compose, o Nginx serve o build e encaminha `/api` para
  o backend.
- **Backend (FastAPI):** expõe a API REST, mantém a sessão e os votos em memória
  e aplica as regras da votação.
- **RabbitMQ:** recebe atualizações do placar na exchange `apuracao.votos`, do
  tipo `fanout`, e as entrega aos consumidores conectados.
- **Docker Compose:** configura a rede entre os serviços e inicia a API somente
  depois que o health check do RabbitMQ passa.

A sessão possui título, opções A/B/C, início e fim. Os dados são compartilhados
pelas telas porque elas consultam o mesmo processo de API; não há estado de
votação simulado ou salvo no navegador.

## Comunicação entre os componentes

1. O navegador envia a criação da votação por HTTP à API.
2. O navegador do eleitor envia o identificador e a opção por HTTP. A API
   valida os dados e, sob a trava da sessão, verifica a opção, o prazo e se o
   eleitor já votou. Só então registra e conta o voto.
3. Para um voto aceito, a API publica o placar atualizado como evento JSON na
   exchange RabbitMQ.
4. O consumer do backend recebe o evento RabbitMQ e o encaminha pelo stream SSE
   `GET /sessoes/atual/eventos` aos navegadores inscritos.
5. Ao conectar ou reconectar, o SSE envia primeiro o snapshot atual da sessão;
   eventos subsequentes atualizam o placar sem recarregar a página.

O navegador conversa somente com a API; não recebe credenciais nem acessa o
RabbitMQ diretamente. A publicação no broker distribui o mesmo placar aos
painéis conectados. Votos simultâneos são serializados pela trava da sessão:
isso torna atômicos o teste de duplicidade e o registro, evitando contagens
perdidas ou dois votos aceitos para o mesmo identificador.

### Contratos principais

| Operação | Endpoint | Resultado |
| --- | --- | --- |
| Criar/substituir votação | `POST /sessoes` | `201` e snapshot da nova sessão |
| Consultar votação atual | `GET /sessoes/atual` | `200`; `404` se ainda não há sessão |
| Registrar voto | `POST /sessoes/{id}/votos` | `201` e placar atualizado |
| Receber apuração | `GET /sessoes/atual/eventos` | Stream SSE com snapshot e eventos |

O corpo de criação contém `titulo`, `opcoes` (uma descrição para cada código
A/B/C) e `duracao_minutos`. O voto contém `eleitor_id` e `opcao`. Rejeições de
negócio usam `400` para opção inválida, `403` para prazo encerrado, `404` para
sessão inexistente e `409` para voto duplicado; dados malformados retornam
`422`.

O evento RabbitMQ é JSON com `sessao_id`, `placar` e `data_hora` em UTC. No SSE,
o primeiro evento é `snapshot`, com os dados atuais da sessão; as atualizações
seguintes são `placar`. Isso permite que uma tela que perdeu eventos recupere o
estado atual ao reconectar, sem guardar histórico no broker.

O identificador do eleitor aceita 11 dígitos ASCII ou o formato
`XXX.XXX.XXX-XX`; os formatos são normalizados antes da checagem de duplicidade.
O CPF fica em memória enquanto a sessão existir e não aparece nos logs
operacionais. A validação verifica somente formato e dígitos verificadores.

## Fluxo do usuário

### Administrador

1. Abre `http://localhost:8080/admin`.
2. Informa título, descrições para as opções A, B e C e duração inteira em
   minutos (de 1 a 43.200).
3. Seleciona **Iniciar votação**.

A interface valida os campos e mostra a confirmação da criação. A sessão passa
a estar disponível nas outras telas. Iniciar uma nova votação substitui a
sessão anterior e zera o placar; essa ação não pode ser desfeita.

### Eleitor

1. Abre `http://localhost:8080/`.
2. Confere o título, opções e tempo restante apresentados pelo servidor.
3. Informa o CPF, escolhe uma opção e confirma o envio.
4. Recebe confirmação ou uma mensagem explicando a rejeição.

Cada identificador pode votar uma vez por sessão. A API rejeita opções que não
pertençam à votação, votos duplicados e votos fora do prazo; o contador da
interface não substitui essa validação do servidor. A API valida formato e
dígitos verificadores do CPF, mas não comprova identidade ou titularidade. Use
somente CPFs sintéticos de teste, como `52998224725`; nunca use dados pessoais
reais.

### Público

1. Abre `http://localhost:8080/investigation` em um ou mais navegadores.
2. Cada painel carrega o placar atual ao conectar, mesmo se já houve votos.
3. Após votos aceitos, acompanha o total, a contagem por opção e os percentuais,
   atualizados via SSE sem recarregar a página.
4. Ao fim do prazo, vê o estado encerrado e o resultado final. A sessão e o
   placar continuam disponíveis enquanto a API permanecer ativa.

Falhas de conexão com a apuração são indicadas na tela; o navegador tenta
reconectar e recebe um snapshot atualizado quando a conexão retorna.

Depois de um voto confirmado, a interface de votação direciona o eleitor à
apuração. Uma rejeição ou resultado de envio não confirmado não provoca esse
redirecionamento. A rota `/admin` não exige autenticação: ocultar ou não divulgar
seu endereço não protege a administração nem os endpoints da API.

## Executar com Docker Compose

### Iniciar os serviços

Pré-requisitos: Docker e Docker Compose. Execute na raiz do repositório:

```sh
docker compose up --build -d
```

Verifique a API:

```sh
curl http://localhost:8000/health
```

Resposta esperada: `{"status":"ok"}`. Se a API ainda estiver inicializando,
aguarde alguns segundos e repita a verificação. Acesse as telas:

| Tela | Endereço |
| --- | --- |
| Administrador | <http://localhost:8080/admin> |
| Sistema de votação | <http://localhost:8080/> |
| Apuração pública | <http://localhost:8080/investigation> |

Abra duas ou mais abas em `/investigation` para acompanhar o mesmo placar. Não
é necessário iniciar os clientes de terminal para usar a interface web.

### Acompanhar logs e encerrar

```sh
docker compose logs -f api
docker compose down
```

O RabbitMQ Management fica em <http://localhost:15672> (usuário e senha padrão:
`guest` / `guest`). A documentação interativa da API fica em
<http://localhost:8000/docs>.

O ambiente local de desenvolvimento do frontend é opcional. Para usá-lo, deixe
API e RabbitMQ ativos, instale as dependências em `frontend/` com `npm ci` e
execute `npm run dev`; o Vite encaminha `/api` para `http://127.0.0.1:8000` por
padrão. O destino pode ser alterado com `VITE_API_PROXY_TARGET`.

## Testes

### Frontend

Os testes do frontend podem rodar sem Docker, com Node.js e npm instalados:

```sh
cd frontend
npm ci
npm test -- --run
npm run lint
npm run build
npm run typecheck
```

### Backend e integração real

Com Docker Compose e RabbitMQ ativos, execute na raiz:

```sh
docker compose run --rm --no-deps \
  -v "$PWD/backend/tests:/app/tests:ro" \
  api python -m unittest discover -s tests -v
```

A suíte unitária cobre validação de entrada, contrato da API, duplicidade,
prazo, concorrência e comportamento dos clientes. O teste de integração inicia
um processo real da API e usa RabbitMQ: verifica publicação, fanout,
atualização SSE recebida por dois painéis, snapshot inicial e snapshot após
reconexão.

O teste de integração requer RabbitMQ acessível em
`amqp://guest:guest@localhost:5672/`; use `RABBITMQ_URL` para apontar a outro
endereço. Sem broker disponível, a integração falha em vez de ser ignorada.
Os demais testes substituem dependências de rede por mocks quando apropriado.

## Implementação legada TCP/UDP

As implementações TCP/UDP pertencem à branch
`main-tcp-udp-implementation`; não são necessárias para executar a interface
web desta branch. Para acessá-las:

```sh
git switch main-tcp-udp-implementation
```

Na branch legada, os comandos de servidor e cliente são:

| Protocolo | Servidor | Cliente |
| --- | --- | --- |
| TCP | `python -m src.server` | `python -m src.client` |
| UDP | `python -m src.server_udp` | `python -m src.client_udp` |

Os servidores usam as portas padrão 5000 (TCP) e 5001 (UDP), iniciam uma
votação com duração padrão de 300 segundos e mantêm estado em memória. Para
cada protocolo, inicie o servidor em um terminal e um ou mais clientes em
terminais separados. Os clientes enviam `JOIN identificador` e `VOTE opção`;
o servidor responde `SUCCESS` ou `ERROR` e transmite atualizações do placar.
Use sempre servidor e cliente do mesmo protocolo. A implementação UDP não
oferece garantias de entrega ou ordem.

## Limitações

### Sessão e armazenamento

- A API mantém a sessão ativa e os votos somente na memória do processo. Ao
  reiniciar a API, esses dados são perdidos.
- Há uma única sessão ativa. Criar outra substitui a anterior e seu placar.
- A execução deve usar um único worker. Com vários processos, cada um teria uma
  cópia independente da sessão e dos votos.

### Acesso e identificação

- A API não autentica usuários nem restringe a criação de sessões a um
  administrador. As rotas não exigem login.
- O CPF é validado pelo formato e pelos dígitos verificadores; isso não confirma
  identidade ou titularidade. O identificador é mantido em memória para impedir
  votos repetidos na sessão.

### Atualizações da apuração

- O registro do voto e a publicação no RabbitMQ são operações separadas. Se a
  publicação falhar depois do registro, o voto continua aceito e a resposta
  informa que a atualização não foi publicada.
- A exchange `fanout` distribui eventos aos consumidores conectados, mas não
  mantém um histórico para quem estiver desconectado. Ao conectar ou
  reconectar, o painel recebe o snapshot atual da API; não há replay dos eventos
  perdidos.
- Não há garantia de entrega ou mecanismo de repetição persistente para eventos
  RabbitMQ.

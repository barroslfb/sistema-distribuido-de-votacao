# Sistema distribuído de votação - Grupo 7

Projeto da disciplina CIN0143. A API **FastAPI** recebe e valida votos HTTP; o
**RabbitMQ** distribui eventos de atualização da apuração aos clientes inscritos.
A implementação legada de votação por **TCP** e **UDP** também está disponível.

## Requisitos

- Python 3.10 ou superior.
- A implementação legada usa apenas a biblioteca padrão. A API requer as dependências de `backend/requirements.txt`.
- Docker e Docker Compose para executar a API em contêineres.
- Node.js e npm para instalar, executar e validar o frontend React.
- Um terminal para o servidor e pelo menos um terminal para cada cliente.

Para instalar as dependências locais da API e dos testes, execute antes de iniciar o Uvicorn ou a suíte:

```sh
python -m pip install -r backend/requirements.txt
```

## Como executar

### Frontend React

O frontend está em `frontend/` e usa React, TypeScript e Vite. A aplicação oferece
telas de administrador, votação e apuração. A integração com o backend está em
implementação e é parcial: o envio da tela de votação usa `POST
/api/sessoes/entrega1/votos`, encaminhado pelo proxy de desenvolvimento do Vite
para `http://127.0.0.1:8000` por padrão. O destino pode ser substituído pela
variável de ambiente `VITE_API_PROXY_TARGET` disponível ao processo do Vite.
Isso corresponde à rota da API `/sessoes/entrega1/votos`. Inicie o backend e o
RabbitMQ conforme as instruções abaixo para usar esse envio. A sessão é fixa
(`entrega1`) e as opções aceitas são os códigos A, B e C; o formulário de
administração não configura a sessão do backend.

No modo de desenvolvimento, o proxy Vite é configurado pela variável
`VITE_API_PROXY_TARGET` (padrão `http://127.0.0.1:8000`). O build servido em
produção usa o Nginx do contêiner frontend: ele atende `/api/`, encaminha para
`http://api:8000/` na rede Compose e remove o prefixo `/api`. O fallback SPA
também permite abrir diretamente as rotas do frontend.

A sessão demonstrativa da API expira cinco minutos após o startup da API, não
cinco minutos após criar uma votação na interface. As telas de administrador e
apuração continuam sendo simulações independentes, com estado local em
`localStorage`; criar ou alterar uma votação nelas não muda o backend nem seus
votos. A tela de apuração não consulta a API nem o RabbitMQ e não representa o
placar real do backend.

Uma falha ao publicar no RabbitMQ pode ocorrer depois de o backend registrar um
voto. Nesse caso a API pode responder com um aviso de publicação, sem desfazer
o voto. Se a resposta não confirmar o resultado, trate-o como desconhecido:
não repita o envio supondo que o primeiro não foi registrado. A aplicação não
tem autenticação nem persistência de backend; os dados locais da simulação
podem ser apagados pelo navegador e não são compartilhados entre dispositivos.

Instale Node.js e npm, depois execute a partir da raiz:

```sh
cd frontend
npm install
npm run dev
```

Para executar o frontend em contêiner com build estático e Nginx:

```sh
# Inicia backend, RabbitMQ e frontend
docker compose up --build -d

# Se backend e RabbitMQ já estiverem rodando, sobe apenas o frontend
# sem reiniciar os serviços existentes
docker compose up --build -d --no-deps frontend
```

Abra `http://localhost:8080`. A porta 8080 do host deve estar livre. O proxy
Nginx do contêiner encaminha as chamadas `/api/` à API do Compose e remove o
prefixo; não depende do proxy de desenvolvimento do Vite. Para parar apenas o
frontend, use `docker compose stop frontend`. Evite reiniciar a API se quiser
preservar a sessão e os votos mantidos em memória.

O Vite informa no terminal o endereço local da aplicação. Os comandos de
verificação também devem ser executados dentro de `frontend/`:

```sh
npm run build
npm run lint
npm run typecheck
```

Os dados das telas de administração e apuração são locais e demonstrativos.
Somente o envio de voto da tela de votação usa a API; isso não conecta a
apuração local ao backend nem torna o sistema adequado a uma eleição real.

O diretório `references/google-ai-studio/` contém uma referência de aplicação
separada. Para executá-la, consulte o README próprio; ela não é o frontend
integrado ao backend deste repositório.

### API FastAPI

A API está em `backend/src/controllers/api.py`. FastAPI foi escolhido para expor endpoints HTTP de forma simples e oferecer validação e documentação automática da API. Após instalar as dependências, inicie-a localmente com:

```sh
cd backend && uvicorn src.controllers.api:app --host 0.0.0.0 --port 8000
```

O health check `GET /health` responde na porta **8000**. Verifique-o com:

```sh
curl http://localhost:8000/health
```

Resposta esperada:

```json
{"status":"ok"}
```

Também é possível iniciar a API pelo Docker Compose:

```sh
docker compose up --build
```

Para encerrar e remover os contêineres:

```sh
docker compose down
```

O Compose inicia o RabbitMQ e, após o broker passar no health check, a API. No startup, a API abre uma conexão AMQP curta, declara o exchange `apuracao.votos` do tipo `fanout` e fecha essa conexão; ela não mantém uma conexão `BlockingConnection` ociosa. RabbitMQ foi escolhido para desacoplar quem publica a apuração dos clientes que a consomem: o exchange `fanout` distribui cada evento a todos os assinantes com filas vinculadas, sem a API precisar conhecer ou chamar cada cliente. O broker fica disponível em `localhost:5672`; a interface de gerenciamento fica em `http://localhost:15672` (usuário e senha padrão: `guest`).

Para verificar disponibilidade, inicialização da API e exchange declarado, execute:

```sh
# Broker saudável (resultado: "Ping succeeded")
docker compose exec rabbitmq rabbitmq-diagnostics -q ping

# API disponível; resultado esperado: {"status":"ok"}
curl http://localhost:8000/health

# O exchange deve aparecer como apuracao.votos / fanout
docker compose exec rabbitmq rabbitmqctl list_exchanges name type

# O startup confirma a declaração; falhas de conexão/declaração aparecem aqui
docker compose logs api
```

Se o broker não estiver disponível ou a declaração falhar, a API não completa o startup; confira os logs e o health check do broker.

Ao executar a API fora do Compose, configure `RABBITMQ_URL` para uma URL AMQP acessível. O padrão local é `amqp://guest:guest@localhost:5672/`. A API não inicia se não conseguir conectar ao broker ou declarar o exchange.

### Cliente de votação no terminal

Com a API em execução e as dependências instaladas, rode a partir da raiz do
repositório:

```sh
cd backend && python -m src.votacao_client
```

Quando solicitado, informe o identificador do eleitor e a opção (por exemplo,
`ana` e `A`). Cada execução envia um voto para a sessão `entrega1` em
`http://localhost:8000` por padrão. A sessão demonstrativa fica aberta por cinco
minutos após a inicialização da API. Para indicar outro endereço ou sessão:

```sh
cd backend && python -m src.votacao_client --api-url http://localhost:9000 --sessao entrega1
```

O cliente exibe a confirmação ou o motivo da rejeição retornado pela API. A
requisição tem tempo limite HTTP de cinco segundos por operação. Em caso de
falha de comunicação, o cliente informa que o registro ficou sem confirmação.

### Registro de votos REST

A API reutiliza a classe `VotingSession` de `backend/src/voting.py`. Ao iniciar, cria a
sessão demonstrativa **entrega1**, com opções A, B e C e duração de 300 segundos.
O estado está em `app.state.sessoes`, apenas em memória. Reiniciar a API zera os
votos e reinicia o prazo. Execute com um único worker: múltiplos processos teriam
sessões independentes. Após cada voto válido, a API publica o placar atualizado
na exchange `apuracao.votos` do RabbitMQ.

Cada sessão mantém os campos `id` (identificador da sessão), `opcoes` (opções
disponíveis), `placar` (contagem por opção), `eleitores` (identificadores que já
votaram), `inicio` e `fim` (instantes UTC que delimitam o prazo). `inicio` é
inclusivo e `fim` é exclusivo. Nesta API, a sessão demonstrativa usa o
identificador `entrega1`, opções A/B/C e janela de 300 segundos.

Envie `POST /sessoes/{sessao_id}/votos`, com corpo JSON:

```json
{"eleitor_id":"ana","opcao":"A"}
```

Os dois campos são strings obrigatórias de 1 a 100 caracteres, sem caracteres de
controle nem espaços nas extremidades. Campos adicionais são rejeitados. As opções
são comparadas exatamente como configuradas na sessão, inclusive maiúsculas.
Para conferir a rejeição de uma opção inválida, envie, por exemplo,
`{"eleitor_id":"carla","opcao":"Z"}`: a API responde **400** com o código
`opcao_invalida`, não registra o voto e não publica evento.

Após validar o formato e localizar a sessão, a ordem é **opção válida → prazo →
voto duplicado → registro**. O prazo inclui o início e exclui o fim. Uma trava por
sessão protege a sequência completa, evitando que dois pedidos simultâneos do mesmo
eleitor sejam registrados. Votos rejeitados não alteram o estado. O método
`registrar_voto()` atualiza o placar e o histórico do eleitor e retorna uma cópia
do placar. As consultas da sessão também são protegidas pela mesma trava.

| HTTP | Resultado |
| --- | --- |
| 201 | Voto registrado; retorna `mensagem`, `sessao_id` e `placar` |
| 400 | `opcao_invalida` |
| 403 | `fora_do_prazo` (ainda não iniciou ou já terminou) |
| 404 | `sessao_inexistente` |
| 409 | `voto_duplicado` |
| 422 | Corpo JSON ou formato dos campos inválido, descrito em `detail` |

Exemplo de resposta 201:

```json
{"mensagem":"Voto registrado com sucesso.","sessao_id":"entrega1","placar":{"A":1,"B":0,"C":0}}
```

Os erros de negócio usam este formato (exemplo de resposta 409):

```json
{"detail":{"codigo":"voto_duplicado","mensagem":"Este eleitor já votou nesta sessão."}}
```

Com a API e o broker iniciados pelos comandos acima, inicie primeiro um cliente
de apuração em cada um de dois terminais separados:

```sh
cd backend && python -m src.services.apuracao_client
```

Depois envie votos de dois eleitores distintos em outro terminal, usando `curl`
em um shell POSIX:

```sh
curl --request POST --url http://localhost:8000/sessoes/entrega1/votos --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"ana","opcao":"A"}'
curl --request POST --url http://localhost:8000/sessoes/entrega1/votos --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"bruno","opcao":"B"}'
```

Cada chamada normal retorna **201 Created** e o placar atualizado. Repita uma
chamada com o mesmo eleitor para observar o erro 409. A documentação interativa
está em `http://localhost:8000/docs`. Para começar de novo no Compose, execute
`docker compose restart api`.

#### Roteiro reproduzível: válido, duplicado e fora do prazo

Reinicie a API para começar uma sessão limpa. O prazo de cinco minutos começa
quando a API inicia (não quando chega o primeiro voto):

```sh
docker compose restart api
```

Em um terminal separado, inicie pelo menos dois clientes de apuração, antes de
enviar votos:

```sh
cd backend && python -m src.services.apuracao_client
```

Em outro terminal, execute as chamadas abaixo logo após o restart. A primeira
deve retornar **201**, com placar `A: 1`; a segunda, com o mesmo eleitor, deve
retornar **409** e `voto_duplicado`. Ela não altera o placar nem publica uma
atualização:

```sh
curl -i --request POST --url http://localhost:8000/sessoes/entrega1/votos --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"roteiro-ana","opcao":"A"}'
curl -i --request POST --url http://localhost:8000/sessoes/entrega1/votos --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"roteiro-ana","opcao":"B"}'
```

Para verificar o prazo sem alterar a aplicação, aguarde os 300 segundos desde
que a API reiniciou e envie um voto de outro eleitor. A resposta deve ser
**403** com `fora_do_prazo`:

```sh
sleep 300
curl -i --request POST --url http://localhost:8000/sessoes/entrega1/votos --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"roteiro-bia","opcao":"B"}'
```

Reiniciar a API inicia uma sessão nova; se os 300 segundos já tiverem passado
antes da primeira chamada, reinicie-a novamente e repita o roteiro.

Os logs operacionais da API são emitidos no console em nível `INFO` ou
`WARNING`. Consulte-os no terminal em que Uvicorn está rodando ou, no Compose,
com:

```sh
docker compose logs -f api
```

Votos aceitos aparecem, por exemplo, como
`INFO src.controllers.api operacao=voto resultado=aceito sessao_id="entrega1" eleitor_id="roteiro-ana"`.
Rejeições incluem `resultado=rejeitado` e o campo `motivo`, por exemplo
`motivo="voto_duplicado"` ou `motivo="fora_do_prazo"`. Cada cliente de apuração
exibe os placares recebidos no próprio terminal e registra
`operacao=rabbitmq_recebimento resultado=sucesso` nos logs.

Ambos os clientes ficam inscritos na exchange `apuracao.votos` (`fanout`) e
devem exibir cada atualização publicada enquanto estiverem conectados. Somente
votos aceitos publicam eventos; votos rejeitados, inclusive opção inválida, não
geram atualização. Inicie o cliente antes de votar: cada cliente cria uma fila
exclusiva e temporária, portanto não recebe eventos publicados antes de se
inscrever; sem clientes conectados não há consumidor para exibir o evento. O
comando do cliente pode ser executado em vários terminais para acompanhar a
mesma publicação em cada instância. Essas filas são independentes e desaparecem
quando o respectivo cliente desconecta; iniciar um cliente depois não reproduz
eventos antigos. O
evento publicado é JSON com `sessao_id`, `placar` e `data_hora` UTC,
por exemplo:

```json
{"sessao_id":"entrega1","placar":{"A":1,"B":0,"C":0},"data_hora":"2026-11-17T12:00:00+00:00"}
```

O voto é registrado em memória antes da tentativa de publicação. Se a publicação
falhar, a API ainda retorna **201**, pois o voto já foi registrado; a resposta
inclui `aviso` informando que a atualização não pôde ser publicada. Esta POC não
tem autenticação nem persistência: reiniciar a API apaga a sessão e os votos.
Também não há retry automático nem confirmação/garantia de entrega pelo broker;
uma falha pode deixar o voto registrado sem evento correspondente, e o cliente
não recebe histórico para recuperar atualizações perdidas.

Os testes em `backend/tests/test_api_votes.py` exercitam o contrato HTTP com a exchange
declarada e a publicação simuladas; não precisam de RabbitMQ. As regras e os
limites do prazo também são cobertos em `backend/tests/test_voting_session_votes.py`.
Os testes de concorrência e publicação real estão em
`backend/tests/test_api_rabbitmq_integration.py`, que inicia um processo real da API e
usa RabbitMQ acessível.

## Arquitetura e protocolo atuais

Estrutura resumida do repositório:

```text
.
├── backend/
│   ├── src/
│   │   ├── controllers/     # API FastAPI
│   │   ├── services/        # Integração RabbitMQ e cliente de apuração
│   │   ├── votacao_client.py # Cliente de votação HTTP no terminal
│   │   └── voting.py        # Regras da sessão REST
│   ├── tests/            # Testes da votação, API e RabbitMQ
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/             # React, build estático e Nginx com proxy para a API
├── references/
│   └── google-ai-studio/ # Aplicação de referência separada
├── docker-compose.yml
└── README.md
```

Somente o envio de voto da tela de votação integra parcialmente com a API. A
administração e a apuração do frontend permanecem simulações independentes.

| Arquivo | Responsabilidade |
| --- | --- |
| `backend/src/controllers/api.py` | Health check, sessão demonstrativa, rota REST de votos e publicação da apuração. |
| `backend/src/voting.py` | Sessão em memória e registro sequencial de votos protegido por trava. |
| `backend/src/services/broker.py` | Conexão AMQP usando `RABBITMQ_URL`, declaração de `apuracao.votos` (`fanout`) e publicação de atualizações. |
| `backend/src/services/apuracao_client.py` | Cliente que assina a exchange e exibe os eventos de apuração. |
| `backend/src/votacao_client.py` | Cliente de terminal que envia votos à API REST. |
| `backend/Dockerfile` / `docker-compose.yml` | Imagem e execução da API e RabbitMQ, com health check do broker e inicialização ordenada. |
| `backend/requirements.txt` | Dependências da API e do cliente RabbitMQ. |
| `backend/tests/` | Testes automatizados da votação, API e integração RabbitMQ. |

Esta documentação cobre a API REST e a integração RabbitMQ, além da
implementação TCP/UDP preservada na branch `main-tcp-udp-implementation`
(consulte a seção abaixo). Os caminhos anteriores de compatibilidade da API
foram substituídos: use `src.controllers.api` (antes `src.api`) e
`src.services.broker` (antes `src.broker`).

Na API, cada voto válido tenta publicar no RabbitMQ um evento JSON contendo
`sessao_id`, uma cópia do `placar` e `data_hora` em UTC. A exchange `fanout`
distribui eventos às filas temporárias dos clientes conectados; eventos não são
armazenados para consumidores que iniciem depois.

## Testes

Com as dependências instaladas, os testes do cliente de votação podem rodar com
o transporte HTTP simulado, sem iniciar a API ou RabbitMQ:

```sh
(cd backend && python -m unittest discover -s tests -p test_votacao_client.py -v)
```

Para executar a suíte completa, incluindo a integração ponta a ponta, instale
as dependências e inicie RabbitMQ antes de rodar a partir da raiz:

```sh
python -m pip install -r backend/requirements.txt
docker compose up --build -d
(cd backend && python -m unittest discover -s tests -v)
```

`test_api_votes.py` usa mocks para a declaração da exchange e a publicação; já
`test_api_rabbitmq_integration.py` não substitui a publicação nem o cliente AMQP:
verifica a inicialização e o health check da API real, votos concorrentes,
entrega `fanout` a múltiplos assinantes e que rejeições não alteram o placar nem
publicam eventos. É este teste de integração que exige RabbitMQ real. `test_broker.py`
simula a falha de conexão e verifica a mensagem de erro sem expor credenciais.
Os testes unitários restantes cobrem regras da sessão, clientes e contrato REST.
Para executar a suíte completa, o broker deve estar acessível em
`amqp://guest:guest@localhost:5672/`; para outro endereço, configure
`RABBITMQ_URL`. Encerre e remova os contêineres com `docker compose down`.

Como alternativa sem instalar Python ou dependências no host, com o Compose e o
RabbitMQ ativos, execute a suíte na imagem da API:

```sh
docker compose run --rm --no-deps -v "$PWD/backend/tests:/app/tests:ro" api python -m unittest discover -s tests -v
```

## Implementação TCP/UDP (Implementação Legada)

Os módulos e testes TCP/UDP são preservados na branch
`main-tcp-udp-implementation`. Para acessá-los, mude para essa branch:

```sh
git checkout main-tcp-udp-implementation
```

Escolha uma das versões e mantenha o servidor em execução enquanto usa os clientes. A votação começa ao iniciar o servidor e dura **300 segundos**, por padrão.

### TCP

Em um terminal, inicie o servidor:

```sh
python -m src.server
```

Em outro terminal, inicie um cliente TCP; repita em outros terminais para adicionar participantes:

```sh
python -m src.client
```

O endereço padrão é `127.0.0.1:5000`.

### UDP

Em um terminal, inicie o servidor:

```sh
python -m src.server_udp
```

Em outro terminal, inicie um cliente UDP; repita em outros terminais para adicionar participantes:

```sh
python -m src.client_udp
```

O endereço padrão é `127.0.0.1:5001`. O cliente UDP também aceita endereço e porta pela linha de comando:

```sh
python -m src.client_udp --host 127.0.0.1 --port 5001
```

Use sempre o cliente correspondente ao protocolo do servidor. TCP e UDP podem ser iniciados simultaneamente nas portas padrão, mas são votações independentes.

### Votar

1. Quando solicitado, informe um identificador sem espaços, por exemplo `alice`. O cliente envia automaticamente `JOIN alice`.
2. Após receber `SUCCESS`, digite `VOTE A`, `VOTE B` ou `VOTE C` e pressione Enter.
3. Um voto aceito recebe `SUCCESS` e gera uma atualização, por exemplo `UPDATE A:1 B:0 C:0`. Ao fim do prazo, os clientes recebem o resultado, por exemplo `END A:1 B:0 C:0`.
4. Para experimentar com mais participantes, abra outros clientes do mesmo protocolo e use identificadores diferentes. Encerre clientes e servidor com `Ctrl+C`.

Cada identificador pode votar uma única vez por votação. Opções inválidas, votos repetidos e votos fora do prazo recebem uma resposta `ERROR` com a descrição do problema.

### Configuração e execução em máquinas diferentes

Por padrão, `127.0.0.1` permite conexões apenas na própria máquina. Para acessar o servidor pela rede, ajuste `HOST` em `src/server.py` ou `src/server_udp.py` para uma interface acessível (por exemplo, `0.0.0.0`) e permita a porta correspondente no firewall. No cliente TCP, altere `HOST` em `src/client.py` para o IP do servidor; no UDP, use `--host IP_DO_SERVIDOR` ou altere `HOST` em `src/client_udp.py`.

As constantes `PORT` nos arquivos do servidor e do cliente devem corresponder; no cliente UDP também é possível usar `--port`. A duração é configurada em segundos pela constante `DURACAO_VOTACAO` do servidor escolhido. Reinicie o servidor após alterar sua configuração.

Na branch TCP/UDP, os clientes enviam `JOIN identificador` e `VOTE opção`; o
servidor responde `SUCCESS` ou `ERROR mensagem`. Após cada voto aceito, envia
`UPDATE A:n B:n C:n`; ao encerrar, envia `END A:n B:n C:n`. TCP enquadra
mensagens por quebra de linha e trata fragmentação/agrupamento; UDP usa
datagramas, sem garantia de entrega ou ordem e sem retransmissão automática.
Identificadores não são autenticados, e votos e associações ficam apenas em
memória. No TCP o identificador está ligado à conexão, mas reconectar não
permite votar novamente; no UDP fica associado ao endereço IP e porta de
origem, e outro endereço não pode assumi-lo. Reiniciar o servidor apaga o
estado. Essa implementação é demonstrativa, não um sistema seguro para eleições
reais.

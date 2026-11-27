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

O frontend React/TypeScript consulta a sessão atual no backend por
`GET /sessoes/atual`, cria uma sessão real por `POST /sessoes` e envia votos
para o identificador retornado pelo servidor. Ao abrir, consulta o servidor
imediatamente e repete a consulta a cada cinco segundos. Não há sessão
automática: crie uma votação na tela de administração antes de votar.

O corpo para criar a sessão é:

```json
{
  "titulo": "Tema de teste",
  "opcoes": [
    {"codigo": "A", "descricao": "Primeira opção"},
    {"codigo": "B", "descricao": "Segunda opção"},
    {"codigo": "C", "descricao": "Terceira opção"}
  ],
  "duracao_minutos": 10
}
```

O backend aceita exatamente uma opção para cada código A, B e C, descrições
distintas e duração inteira de 1 a 43.200 minutos. Criar outra sessão substitui
a sessão ativa e seu placar.

O `eleitor_id` do voto deve ser um CPF escrito com 11 dígitos ASCII (`0`–`9`)
ou no formato `XXX.XXX.XXX-XX`; a API valida os dígitos verificadores e
normaliza ambos os formatos para os mesmos 11 dígitos antes de verificar voto
duplicado na sessão. Isso valida apenas o formato e o checksum: não verifica
que o CPF exista nem que pertença à pessoa que está votando. CPF é dado
sensível; evite usar CPFs reais nesta demonstração. Os valores usados nos
exemplos abaixo são CPFs sintéticos de teste matematicamente válidos; não os
interprete como prova de identidade, existência ou titularidade.

No modo de desenvolvimento, o proxy Vite é configurado pela variável
`VITE_API_PROXY_TARGET` (padrão `http://127.0.0.1:8000`). O build servido em
produção usa o Nginx do contêiner frontend: ele encaminha `/api/` para
`http://api:8000/` na rede Compose, removendo o prefixo `/api`; o fallback SPA
permite abrir diretamente as rotas do frontend.

Administração, votação e apuração usam o servidor; o frontend não mantém
sessões nem placares de mock em `localStorage`. A apuração exibe o snapshot
consultado periodicamente, não é uma fonte persistente ou transacional.

### Navegação e acesso

`/` abre a votação; `/admin`
abre a administração e `/investigation` abre a apuração por URL direta, sem
menu de navegação. Após um voto confirmado, a interface segue para
`/investigation`; votos rejeitados ou sem confirmação não são tratados
como sucesso nem provocar esse redirecionamento.

Não há autenticação. A ausência de um link para `/admin` não protege essa rota,
e ocultar a tela administrativa não protege os endpoints da API. A API não
implementa autorização de administrador nem autentica eleitores.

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

O estado é volátil e não há autenticação. Reiniciar a API apaga a sessão e os
votos; iniciar mais de um worker pode criar estados independentes por processo.
Se a criação ou o voto terminar com erro de comunicação, o resultado pode ser
desconhecido: consulte a sessão atual antes de repetir, pois a requisição pode
ter sido processada. Se a publicação RabbitMQ falhar após um voto aceito, a API
retorna `201` com `aviso`; o voto permanece registrado, mas não há garantia de
que o evento de apuração tenha sido entregue.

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

O Compose inicia o RabbitMQ e, após o broker passar no health check, a API. No startup, a API abre uma conexão AMQP curta, declara o exchange `apuracao.votos` do tipo `fanout` e fecha essa conexão; ela não mantém uma conexão `BlockingConnection` ociosa. A API inicia sem sessão; crie uma usando `POST /sessoes`. RabbitMQ desacopla a publicação de eventos dos clientes consumidores: o exchange `fanout` distribui cada evento aos assinantes com filas vinculadas. O broker fica disponível em `localhost:5672`; a interface de gerenciamento fica em `http://localhost:15672` (usuário e senha padrão: `guest`).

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

Com a API em execução, crie uma sessão por `POST /sessoes` e copie o campo `id`
da resposta. O cliente CLI ainda tem `entrega1` como valor padrão legado, mas a
API inicia sem sessão e não cria uma sessão com esse ID. Portanto, informe
sempre o UUID retornado em `--sessao`; o cliente não consulta a sessão ativa
automaticamente:

```sh
cd backend && python -m src.votacao_client --api-url http://localhost:8000 --sessao "<ID-retornado-pela-API>"
```

Quando solicitado, informe um CPF sintético de teste (por exemplo,
`52998224725`) e a opção, como `A`. Não use um CPF real.

O cliente exibe a confirmação ou o motivo da rejeição retornado pela API. A
requisição tem tempo limite HTTP de cinco segundos por operação. Em caso de
falha de comunicação, o cliente informa que o registro ficou sem confirmação.

### Registro de votos REST

A API reutiliza a classe `VotingSession` de `backend/src/voting.py`. Ela inicia
sem sessão. Crie/substitua a sessão ativa por `POST /sessoes`; o prazo começa
quando a solicitação de criação é processada. Estado e votos ficam em
`app.state.sessoes` apenas em memória: reiniciar a API apaga tudo. Execute com
um único worker, pois múltiplos processos mantêm sessões independentes. Após
cada voto válido, a API tenta publicar o placar na exchange `apuracao.votos`.

Envie `POST /sessoes` com título, exatamente três opções (uma para cada código
A/B/C) e duração inteira em minutos entre 1 e 43.200. Título e descrições devem
ser texto válido sem espaços externos; descrições precisam ser distintas.
Campos adicionais são rejeitados. A criação retorna **201** e substitui a
sessão ativa, incluindo seu placar anterior. Exemplo:

```sh
curl --request POST --url http://localhost:8000/sessoes \
  --header 'Content-Type: application/json' \
  --data '{"titulo":"Tema de teste","opcoes":[{"codigo":"A","descricao":"Primeira opção"},{"codigo":"B","descricao":"Segunda opção"},{"codigo":"C","descricao":"Terceira opção"}],"duracao_minutos":10}'
```

O corpo de resposta contém `id` (UUID gerado), `titulo`, `opcoes` com
`codigo`, `descricao` e `votos`, além de `inicio`, `fim`, `estado`,
`atualizado_em` e `hora_servidor`. `GET /sessoes/atual` retorna esse snapshot
atualizado; antes da primeira criação responde **404**. A API usa esse endpoint
para leitura, e o frontend consulta-o imediatamente e depois a cada cinco
segundos.

Copie o UUID do campo `id` da resposta para os comandos abaixo. Por exemplo,
defina `SESSION_ID` no shell com o valor efetivamente retornado:

```sh
SESSION_ID="<id retornado pelo POST /sessoes>"
```

Se a consulta falhar, o frontend informa a falha; quando tinha um snapshot
anterior, ele pode estar desatualizado e o envio de voto fica bloqueado até a
reconexão. Erros de validação no corpo de criação retornam **422**.

Cada sessão mantém placar e eleitores em memória. O intervalo ativo inclui
`inicio` e exclui `fim`; após a duração configurada, o snapshot indica
`encerrada` e os votos são recusados.

Envie `POST /sessoes/{sessao_id}/votos`, com corpo JSON:

```json
{"eleitor_id":"52998224725","opcao":"A"}
```

`eleitor_id` aceita CPF válido com 11 dígitos ASCII ou no formato
`XXX.XXX.XXX-XX`; `opcao` é string obrigatória de 1 a 100 caracteres. Campos
adicionais são rejeitados, e as opções são comparadas exatamente como
configuradas na sessão, inclusive maiúsculas.
Para conferir a rejeição de uma opção inválida, envie, por exemplo,
`{"eleitor_id":"52998224725","opcao":"Z"}`: a API responde **400** com o código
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

Exemplo de resposta 201 (o ID é gerado a cada criação):

```json
{"mensagem":"Voto registrado com sucesso.","sessao_id":"<id-da-sessao>","placar":{"A":1,"B":0,"C":0}}
```

Os erros de negócio usam este formato (exemplo de resposta 409):

```json
{"detail":{"codigo":"voto_duplicado","mensagem":"Este eleitor já votou nesta sessão."}}
```

Depois de criar uma sessão e guardar o `id` retornado, inicie um cliente de
apuração em cada um de dois terminais separados:

```sh
cd backend && python -m src.services.apuracao_client
```

Depois envie votos de dois eleitores distintos em outro terminal, usando `curl`
em um shell POSIX:

```sh
curl --request POST --url "http://localhost:8000/sessoes/$SESSION_ID/votos" --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"52998224725","opcao":"A"}'
curl --request POST --url "http://localhost:8000/sessoes/$SESSION_ID/votos" --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"11144477735","opcao":"B"}'
```

Cada chamada normal retorna **201 Created** e o placar atualizado. Repita uma
chamada com o mesmo eleitor para observar o erro 409. A documentação interativa
está em `http://localhost:8000/docs`. Para recomeçar sem reiniciar os serviços,
crie outra sessão com `POST /sessoes`; isso substitui a sessão ativa e zera o
placar.

#### Roteiro reproduzível: válido, duplicado e fora do prazo

Crie uma sessão nova (isso substitui a sessão ativa) com duração de um minuto,
usando `POST /sessoes` conforme o exemplo acima. O prazo começa no momento da
criação e o `id` retornado deve ser usado nos pedidos de voto.

Em um terminal separado, inicie pelo menos dois clientes de apuração, antes de
enviar votos:

```sh
cd backend && python -m src.services.apuracao_client
```

Em outro terminal, use o `SESSION_ID` definido com o ID recebido. A primeira
chamada deve retornar **201**; a segunda, com o mesmo CPF em outro formato,
deve retornar
**409** e `voto_duplicado`, sem alterar o placar nem publicar atualização:

```sh
curl -i --request POST --url "http://localhost:8000/sessoes/$SESSION_ID/votos" --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"52998224725","opcao":"A"}'
curl -i --request POST --url "http://localhost:8000/sessoes/$SESSION_ID/votos" --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"529.982.247-25","opcao":"B"}'
```

Após o minuto configurado na criação, envie um voto de outro eleitor para o
mesmo ID. A resposta deve ser **403** com `fora_do_prazo`:

```sh
sleep 60
curl -i --request POST --url "http://localhost:8000/sessoes/$SESSION_ID/votos" --header 'Content-Type: application/json' --data-raw '{"eleitor_id":"11144477735","opcao":"B"}'
```

Reiniciar a API apaga a sessão e os votos; crie outra sessão usando
`POST /sessoes` para recomeçar.

Os logs operacionais da API são emitidos no console em nível `INFO` ou
`WARNING`. Consulte-os no terminal em que Uvicorn está rodando ou, no Compose,
com:

```sh
docker compose logs -f api
```

Votos aceitos aparecem, por exemplo, como
`INFO src.controllers.api operacao=voto resultado=aceito sessao_id="<id-da-sessao>"`.
Os logs operacionais não incluem CPF. Rejeições incluem `resultado=rejeitado` e o campo `motivo`, por exemplo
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
{"sessao_id":"<id-da-sessao>","placar":{"A":1,"B":0,"C":0},"data_hora":"2026-11-17T12:00:00+00:00"}
```

O voto é registrado em memória antes da tentativa de publicação. Se a publicação
falhar, a API ainda retorna **201**, pois o voto já foi registrado; a resposta
inclui `aviso` informando que a atualização não pôde ser publicada. Esta POC não
tem autenticação nem persistência: reiniciar a API apaga a sessão e os votos.
CPFs validados ficam na memória do processo como identificadores de eleitores
da sessão e são usados para bloquear votos duplicados. A API não verifica a
titularidade dos CPFs; embora remova valores de CPF das respostas de erro e
dos logs operacionais, eles continuam sendo dados sensíveis enviados ao
servidor.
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
├── docker-compose.yml
└── README.md
```

As telas de administração, votação e apuração consultam e alteram a sessão
ativa do backend. Não há mock nem cópia local persistida da votação.

| Arquivo | Responsabilidade |
| --- | --- |
| `backend/src/controllers/api.py` | Health check, criação e snapshot da sessão ativa, rota REST de votos e publicação da apuração. |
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

O backend contém 22 testes automatizados.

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

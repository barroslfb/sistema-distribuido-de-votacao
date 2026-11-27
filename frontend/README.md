# Frontend — Sistema Distribuído de Votação

Interface React, TypeScript e Vite conectada ao backend. Não há sessão de
votação criada automaticamente: ao iniciar, o frontend consulta
`GET /sessoes/atual` e repete essa consulta a cada cinco segundos. A tela de
administração cria sessões reais no servidor, e as telas de votação e apuração
usam o snapshot da sessão ativa. O frontend não usa `localStorage` nem placar
mock.

## Criar uma sessão

O formulário administrativo envia `POST /sessoes` com título, as opções A/B/C
e duração inteira em minutos. O contrato é:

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

A API responde `201` com o identificador gerado e um snapshot que inclui título,
opções, contagem de votos, início, fim, estado e horário do servidor. A leitura
`GET /sessoes/atual` responde `404` se ainda não foi criada uma sessão. Criar
outra substitui integralmente a sessão ativa e seu placar. O prazo inicia no
momento da criação.

Votos são enviados à sessão identificada pelo servidor. Uma falha de
comunicação pode deixar a criação ou o voto com resultado desconhecido; o
frontend não reenvia automaticamente. A consulta periódica atualiza a sessão,
mas não confirma individualmente se um voto foi registrado. Se o RabbitMQ falhar
depois de o voto ter sido registrado, a API
retorna `201` com um aviso: o placar permanece alterado, mas a publicação do
evento não foi confirmada.

Para votar, `eleitor_id` deve conter 11 dígitos ASCII ou usar a forma
`XXX.XXX.XXX-XX`. A API valida o checksum e normaliza os dois formatos para
comparar duplicidade por sessão, então as duas formas do mesmo CPF contam como
o mesmo eleitor. A validação não consulta cadastro nem verifica titularidade.
Use apenas CPFs sintéticos de teste; não envie dados pessoais reais. CPFs são
dados sensíveis e ficam em memória na API enquanto a sessão existir. Os logs
operacionais não incluem o CPF.

## Executar

Com Node.js e npm instalados, em desenvolvimento:

```sh
npm install
npm run dev
```

O Vite encaminha `/api` para `http://127.0.0.1:8000` por padrão. O destino pode
ser definido pela variável de ambiente de processo `VITE_API_PROXY_TARGET`.
Inicie antes a API e o RabbitMQ; a API não completa o startup se não conseguir
conectar ao broker e declarar a exchange.

Para executar a versão de produção em contêiner:

```sh
docker compose up --build -d
```

Se API e RabbitMQ já estiverem ativos e não devam ser reiniciados, inicie
somente o frontend:

```sh
docker compose up --build -d --no-deps frontend
```

Acesse `http://localhost:8080` (porta 8080 do host livre). O Nginx encaminha
`/api/` para `http://api:8000/` pela rede Compose, removendo o prefixo, e usa
fallback SPA para rotas diretas. O proxy Vite vale somente para desenvolvimento.

## Limitações

Sessões e votos vivem apenas na memória do processo da API. Reiniciar a API
apaga os dados; use um único worker, pois vários processos teriam estados
independentes. Não há autenticação, persistência, isolamento por usuário ou
garantia de entrega RabbitMQ. Uma sessão nova substitui a anterior. Sem sessão,
o frontend mostra a ausência de votação; falhas de conexão podem impedir a
criação, leitura ou envio e deixar o resultado da requisição desconhecido.

## Navegação e acesso

`/` abre a votação;
`/admin` abre a administração e `/investigation` abre a apuração por URL direta,
sem menu de navegação. Depois de um voto confirmado, o frontend redireciona
para `/investigation`; rejeição ou resultado não confirmado não dispara esse
redirecionamento.

Não há autenticação. Não exibir um link para `/admin` não protege a rota nem
restringe os endpoints da API: não há autenticação de usuário ou autorização de
administrador no backend.

Verificações do frontend: `npm run typecheck`, `npm run lint`, `npm test` e
`npm run build`. As rotas são `/`, `/admin` e `/investigation`.

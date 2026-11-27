# Frontend — Sistema Distribuído de Votação

Interface React, TypeScript e Vite com integração parcial ao backend. A tela de
votação envia votos reais para a sessão fixa `entrega1`, usando os códigos de
opção A, B ou C. Durante o desenvolvimento, o Vite encaminha `/api` para
`http://127.0.0.1:8000` por padrão; o destino pode ser configurado por meio da
variável de ambiente de processo `VITE_API_PROXY_TARGET`. Assim, o envio é
feito para `POST /api/sessoes/entrega1/votos`, correspondente à rota
`POST /sessoes/entrega1/votos` da API. Inicie o backend e RabbitMQ conforme o
README raiz.

O proxy Vite vale somente para desenvolvimento. O build de produção usa o
Nginx incluído na imagem Docker: ele encaminha `/api/` para `http://api:8000/`
na rede Compose e remove o prefixo `/api`. O Nginx também redireciona rotas
SPA desconhecidas para `index.html`, permitindo abrir diretamente rotas como
`/voting`.

Para construir e iniciar a pilha com Docker Compose:

```sh
docker compose up --build -d
```

Se a API e o RabbitMQ já estão em execução e não devem ser reiniciados, suba
somente o frontend:

```sh
docker compose up --build -d --no-deps frontend
```

Acesse `http://localhost:8080` (a porta 8080 do host precisa estar livre).
Para interromper somente o frontend, execute `docker compose stop frontend`.
Não é necessário alterar o comportamento da aplicação nem configurar o proxy
de desenvolvimento para usar o contêiner de produção.

A sessão da API dura cinco minutos a partir do startup da API. Esse prazo não
começa quando uma votação é criada no frontend. As telas de administrador e
apuração continuam sendo simulações locais: criar uma votação ou alterar dados
nessas telas não configura a sessão nem altera votos no backend. A tela de
apuração local não consulta a API nem RabbitMQ e não mostra o resultado real dos
votos recebidos pelo backend.

O backend não oferece autenticação ou persistência; reiniciar a API apaga seus
votos e cria uma sessão nova. O estado das simulações locais fica no
`localStorage` do navegador e pode ser removido pelo usuário. A integração não
sincroniza dados entre navegadores ou dispositivos. Se a API retornar um aviso
de falha de publicação, o voto foi registrado, mas sua atualização no broker
não foi confirmada. Não trate o aviso como rejeição nem reenvie
automaticamente o mesmo voto.

```sh
npm install
npm run dev
```

Verificações: `npm run typecheck`, `npm run lint`, `npm test` e `npm run build`. A aplicação oferece as rotas `/admin`, `/voting` e `/investigation`, além dos aliases em português. Os ativos institucionais foram preservados da referência exportada.

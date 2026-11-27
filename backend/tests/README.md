# Testes do backend

O backend tem 22 testes automatizados, cobrindo regras de voto, os endpoints de
criação e consulta de sessão, substituição de sessão, snapshots de placar,
validação de CPF, API, clientes de terminal e integração real com RabbitMQ.

## Dependências e execução

Na raiz do repositório, instale as dependências e inicie o RabbitMQ:

```sh
python -m pip install -r backend/requirements.txt
docker compose up -d rabbitmq
cd backend
python -m unittest discover -s tests -v
```

O teste `test_api_rabbitmq_integration.py` inicia um processo real da API e
precisa de RabbitMQ acessível em `amqp://guest:guest@localhost:5672/`; defina
`RABBITMQ_URL` para usar outro endereço. Os demais testes substituem as
dependências de rede por mocks quando apropriado. Sem broker disponível, o
teste de integração falha, não é ignorado automaticamente.

## Sessões e API

`test_api_sessions.py` verifica que a API inicia sem sessão, aceita
`POST /sessoes`, retorna snapshot em `GET /sessoes/atual`, rejeita payloads
inválidos, substitui a sessão ativa, reflete votos no snapshot e respeita o
prazo. O estado da API é em memória; reiniciar o processo remove a sessão e os
votos. `test_api_votes.py` cobre o contrato HTTP e cenários de publicação
simulada. Os testes de integração cobrem votos concorrentes e entrega real de
eventos RabbitMQ a múltiplos assinantes.

Os testes de voto validam CPFs com 11 dígitos ASCII ou no formato pontuado,
rejeitam formato/checksum inválido e verificam que os dois formatos do mesmo
CPF são normalizados para a checagem de duplicidade. Também verificam que o
CPF não aparece em respostas de erro nem nos logs operacionais. A validação
comprova apenas o formato matemático, não existência ou titularidade; use
somente CPFs sintéticos de teste. CPFs são dados sensíveis mantidos em memória
na sessão e não devem ser enviados como dados reais.

Encerre apenas o broker de teste quando apropriado com `docker compose stop
rabbitmq`; evite reiniciar a API se precisar preservar a sessão ativa em
memória.

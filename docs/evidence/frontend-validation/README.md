# Evidências de validação do frontend

Data: 26/11/2026. Foram comparadas as três rotas do protótipo e da nova aplicação em 1440 × 1000 e 390 × 844. As capturas geradas na auditoria foram removidas posteriormente. O protótipo foi executado a partir de uma cópia temporária; os horários e cronômetros variavam. A apuração nova identifica explicitamente a simulação local.

## Fluxo entre abas

Em três abas de uma mesma origem, uma sessão criada na administração apareceu na aba de votação; um voto na opção A apareceu na apuração como 1 voto e 100,0%. Um segundo envio com a mesma identificação foi rejeitado. Após recarregar as páginas de votação e apuração, os dados permaneceram. Para testar o encerramento sem aguardar 15 minutos, o prazo foi alterado no localStorage de uma aba: as outras exibiram a votação encerrada e o botão de envio desabilitado.

O formulário administrativo exibiu erros para título e opções vazios e uma confirmação após criação. Os testes usaram dados exclusivamente locais. A inicialização normal cria automaticamente uma sessão demonstrativa, portanto o estado sem sessão não foi alcançado pelo fluxo normal.

## Independência e ambiente

Com autorização, API e RabbitMQ foram parados; a página de apuração abriu pelo Vite local com ambos parados. Os serviços foram reiniciados, e o RabbitMQ retornou saudável. A parada apagou o estado em memória da API. Na inspeção de rede da sessão de teste, os recursos observados vieram da origem local do Vite; não foram observadas requisições à API ou a serviços externos. Não foram observados erros da aplicação na consulta ao console.

Na automação `agent-browser`, comandos `click` retornaram sucesso sem acionar os botões nesta sessão, enquanto `element.click()` pelo DOM acionou os mesmos fluxos. Outra inspeção anterior conseguiu executar cliques normalmente. A causa específica da diferença na automação não foi determinada; cliques via DOM não comprovam por si só a interação física por ponteiro.

`localStorage` é uma simulação e não fornece coordenação transacional entre abas nem prevenção confiável de duplicidade.

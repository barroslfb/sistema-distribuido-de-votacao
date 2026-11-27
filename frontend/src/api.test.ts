import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { submitVote } from './api';

function mockFetch(implementation: typeof fetch): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => { globalThis.fetch = original; };
}

test('envia voto e converte a resposta de sucesso', async () => {
  let request: RequestInit | undefined;
  const restore = mockFetch(async (input, init) => {
    assert.equal(input, '/api/sessoes/entrega1/votos');
    request = init;
    return new Response(JSON.stringify({
      mensagem: 'Voto registrado.',
      sessao_id: 'entrega1',
      placar: { A: 2, B: 1 },
    }), { status: 201 });
  });
  try {
    assert.deepEqual(await submitVote('eleitor', 'A'), {
      kind: 'success',
      message: 'Voto registrado.',
      sessionId: 'entrega1',
      scoreboard: { A: 2, B: 1 },
    });
    assert.equal(request?.method, 'POST');
    assert.equal(request?.headers && (request.headers as Record<string, string>)['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(String(request?.body)), { eleitor_id: 'eleitor', opcao: 'A' });
  } finally {
    restore();
  }
});

test('retorna aviso junto com voto registrado', async () => {
  const restore = mockFetch(async () => new Response(JSON.stringify({
    mensagem: 'Voto registrado.',
    sessao_id: 'entrega1',
    placar: { A: 1 },
    aviso: 'Apuração indisponível.',
  }), { status: 201 }));
  try {
    assert.deepEqual(await submitVote('eleitor', 'A'), {
      kind: 'success',
      message: 'Voto registrado.',
      sessionId: 'entrega1',
      scoreboard: { A: 1 },
      warning: 'Apuração indisponível.',
    });
  } finally {
    restore();
  }
});

test('converte rejeição HTTP em resultado rejeitado sem vazar campos extras', async () => {
  const restore = mockFetch(async () => new Response(JSON.stringify({
    detail: { codigo: 'voto_duplicado', mensagem: 'Voto já registrado.', eleitor_id: 'privado' },
  }), { status: 409 }));
  try {
    assert.deepEqual(await submitVote('eleitor', 'A'), {
      kind: 'rejected',
      code: 'voto_duplicado',
      message: 'Voto já registrado.',
    });
  } finally {
    restore();
  }
});

test('trata falha de transporte e respostas inesperadas como desconhecidas, sem retry', async () => {
  let calls = 0;
  const restore = mockFetch(async () => {
    calls += 1;
    throw new Error('network');
  });
  try {
    assert.equal((await submitVote('eleitor', 'A')).kind, 'unknown');
    assert.equal(calls, 1);
  } finally {
    restore();
  }

  const restoreUnexpected = mockFetch(async () => new Response('{}', { status: 200 }));
  try {
    assert.equal((await submitVote('eleitor', 'A')).kind, 'unknown');
  } finally {
    restoreUnexpected();
  }
});

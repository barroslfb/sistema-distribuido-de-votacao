import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createSession, getSession, parseSession, submitVote } from './api';

const snapshot = {
  id: 'nova/1', titulo: 'Pergunta',
  opcoes: [{ codigo: 'A', descricao: 'Um', votos: 2 }, { codigo: 'B', descricao: 'Dois', votos: 0 }, { codigo: 'C', descricao: 'Três', votos: 1 }],
  inicio: '2026-01-01T12:00:00Z', fim: '2026-01-01T12:15:00Z',
  estado: 'em_andamento', atualizado_em: '2026-01-01T12:01:00Z', hora_servidor: '2026-01-01T12:02:00Z',
};

test('interpreta snapshot do servidor e rejeita dados inválidos', () => {
  const session = parseSession(snapshot, 123);
  assert.equal(session?.id, 'nova/1');
  assert.equal(session?.options[0].votes, 2);
  assert.equal(session?.duration, 15);
  assert.equal(session?.receivedAt, 123);
  assert.equal(parseSession({ ...snapshot, fim: 'inválido' }), null);
  assert.equal(parseSession({ ...snapshot, opcoes: [snapshot.opcoes[0], snapshot.opcoes[0], snapshot.opcoes[2]] }), null);
});

test('consulta sessão atual, ausência e falha de rede', async () => {
  let restore = mockFetch(async () => new Response(JSON.stringify({ detail: { codigo: 'sessao_inexistente' } }), { status: 404 }));
  try { assert.deepEqual(await getSession(), { kind: 'ok', session: null }); } finally { restore(); }
  restore = mockFetch(async () => new Response(JSON.stringify(snapshot), { status: 200 }));
  try { const result = await getSession(); assert.equal(result.kind, 'ok'); if (result.kind === 'ok') assert.equal(result.session?.id, 'nova/1'); } finally { restore(); }
  restore = mockFetch(async () => { throw new Error('offline'); });
  try { assert.equal((await getSession()).kind, 'error'); } finally { restore(); }
});

test('cria sessão sem repetição e envia contrato de opções', async () => {
  let calls = 0;
  const restore = mockFetch(async (input, init) => {
    calls++;
    assert.equal(input, '/api/sessoes');
    assert.deepEqual(JSON.parse(String(init?.body)), { titulo: 'Pergunta', opcoes: [{ codigo: 'A', descricao: 'Um' }], duracao_minutos: 15 });
    return new Response(JSON.stringify(snapshot), { status: 201 });
  });
  try { assert.equal((await createSession('Pergunta', [{ code: 'A', label: 'Um' }], 15)).kind, 'success'); assert.equal(calls, 1); } finally { restore(); }
});

test('criação rejeitada, resposta inválida e falhas não geram reenvio', async () => {
  for (const [status, body, expected] of [
    [422, '{}', 'rejected'], [500, '{}', 'unknown'],
    [201, '{}', 'unknown'], [201, 'não é JSON', 'unknown'],
  ] as const) {
    let calls = 0;
    const restore = mockFetch(async () => { calls++; return new Response(body, { status }); });
    try {
      assert.equal((await createSession('Pergunta', [], 15)).kind, expected);
      assert.equal(calls, 1);
    } finally { restore(); }
  }
  let calls = 0;
  const restore = mockFetch(async () => { calls++; throw new Error('offline'); });
  try { assert.equal((await createSession('Pergunta', [], 15)).kind, 'unknown'); assert.equal(calls, 1); } finally { restore(); }
});

test('consulta rejeita erros HTTP, JSON inválido e snapshot inválido', async () => {
  for (const [status, body] of [[500, '{}'], [200, '{'], [200, '{}']] as const) {
    const restore = mockFetch(async () => new Response(body, { status }));
    try { assert.equal((await getSession()).kind, 'error'); } finally { restore(); }
  }
});

test('codifica identificador da sessão na URL de voto', async () => {
  const restore = mockFetch(async input => {
    assert.equal(input, '/api/sessoes/nova%2F1/votos');
    return new Response('{}', { status: 500 });
  });
  try { assert.equal((await submitVote('nova/1', 'pessoa', 'B')).kind, 'unknown'); } finally { restore(); }
});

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
    assert.deepEqual(await submitVote('entrega1', 'eleitor', 'A'), {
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
    assert.deepEqual(await submitVote('entrega1', 'eleitor', 'A'), {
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
    assert.deepEqual(await submitVote('entrega1', 'eleitor', 'A'), {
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
    assert.equal((await submitVote('entrega1', 'eleitor', 'A')).kind, 'unknown');
    assert.equal(calls, 1);
  } finally {
    restore();
  }

  const restoreUnexpected = mockFetch(async () => new Response('{}', { status: 200 }));
  try {
    assert.equal((await submitVote('entrega1', 'eleitor', 'A')).kind, 'unknown');
  } finally {
    restoreUnexpected();
  }
});

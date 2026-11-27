export type VoteResult =
  | { kind: 'success'; message: string; sessionId: string; scoreboard: Record<string, number>; warning?: string }
  | { kind: 'rejected'; code: string; message: string }
  | { kind: 'unknown'; message: string };

const endpoint = '/api/sessoes/entrega1/votos';
const unknownResult = (): VoteResult => ({
  kind: 'unknown',
  message: 'Não foi possível confirmar o resultado do voto.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validScoreboard(value: unknown): value is Record<string, number> {
  return isRecord(value) &&
    Object.values(value).every((count) => typeof count === 'number' && Number.isFinite(count));
}

export async function submitVote(voterId: string, option: string): Promise<VoteResult> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eleitor_id: voterId, opcao: option }),
    });
  } catch {
    return unknownResult();
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return unknownResult();
  }

  if (response.status === 201) {
    if (!isRecord(body) ||
      typeof body.mensagem !== 'string' ||
      typeof body.sessao_id !== 'string' ||
      !validScoreboard(body.placar)) {
      return unknownResult();
    }

    return {
      kind: 'success',
      message: body.mensagem,
      sessionId: body.sessao_id,
      scoreboard: body.placar,
      ...(typeof body.aviso === 'string' ? { warning: body.aviso } : {}),
    };
  }

  if ([400, 403, 404, 409, 422].includes(response.status)) {
    const detail = isRecord(body) && isRecord(body.detail) ? body.detail : null;
    const code = detail && typeof detail.codigo === 'string' ? detail.codigo : `http_${response.status}`;
    const message = detail && typeof detail.mensagem === 'string'
      ? detail.mensagem
      : 'O voto foi rejeitado.';
    return { kind: 'rejected', code, message };
  }

  return unknownResult();
}

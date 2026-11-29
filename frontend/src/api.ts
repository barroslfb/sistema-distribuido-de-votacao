import { codes, type Code, type Session } from './model';

export type VoteResult =
  | { kind: 'success'; message: string; sessionId: string; scoreboard: Record<string, number>; warning?: string }
  | { kind: 'rejected'; code: string; message: string }
  | { kind: 'unknown'; message: string };

export type SessionResult = { kind: 'ok'; session: Session | null } | { kind: 'error'; message: string };
export type CreateResult = { kind: 'success'; session: Session } | { kind: 'rejected' | 'unknown'; message: string };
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

export function parseSession(value: unknown, receivedAt = Date.now()): Session | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id || typeof value.titulo !== 'string' ||
      !Array.isArray(value.opcoes) || value.opcoes.length !== 3 ||
      typeof value.inicio !== 'string' || typeof value.fim !== 'string' || typeof value.atualizado_em !== 'string' ||
      typeof value.hora_servidor !== 'string' || (value.estado !== 'em_andamento' && value.estado !== 'encerrada')) return null;
  const start = Date.parse(value.inicio), end = Date.parse(value.fim), updated = Date.parse(value.atualizado_em), server = Date.parse(value.hora_servidor);
  if (![start, end, updated, server].every(Number.isFinite)) return null;
  const options: Session['options'] = [];
  for (const option of value.opcoes) {
    if (!isRecord(option) || !codes.includes(option.codigo as Code) || typeof option.descricao !== 'string' ||
        typeof option.votos !== 'number' || !Number.isInteger(option.votos) || option.votos < 0) return null;
    options.push({ code: option.codigo as Code, label: option.descricao, votes: option.votos });
  }
  if (new Set(options.map(option => option.code)).size !== 3) return null;
  return { id: value.id, title: value.titulo, options, duration: (end - start) / 60000, endsAt: end, updatedAt: updated, serverNow: server, receivedAt, status: value.estado };
}

export async function getSession(): Promise<SessionResult> {
  try {
    const response = await fetch('/api/sessoes/atual', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (response.status === 404) {
      const body = await response.json().catch(() => null) as unknown;
      if (isRecord(body) && isRecord(body.detail) && body.detail.codigo === 'sessao_inexistente') {
        return { kind: 'ok', session: null };
      }
      return { kind: 'error', message: 'Não foi possível consultar a votação no servidor.' };
    }
    if (!response.ok) return { kind: 'error', message: 'Não foi possível consultar a votação no servidor.' };
    const session = parseSession(await response.json());
    return session ? { kind: 'ok', session } : { kind: 'error', message: 'O servidor retornou dados de sessão inválidos.' };
  } catch { return { kind: 'error', message: 'Não foi possível conectar ao servidor.' }; }
}

export async function createSession(title: string, options: { code: Code; label: string }[], duration: number): Promise<CreateResult> {
  try {
    const response = await fetch('/api/sessoes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ titulo: title, opcoes: options.map(o => ({ codigo: o.code, descricao: o.label })), duracao_minutos: duration }), signal: AbortSignal.timeout(10000) });
    if (response.status === 201) {
      const session = parseSession(await response.json());
      return session ? { kind: 'success', session } : { kind: 'unknown', message: 'Não foi possível confirmar a criação da votação.' };
    }
    if (response.status >= 400 && response.status < 500) return { kind: 'rejected', message: 'O servidor rejeitou a criação da votação. Verifique os dados informados.' };
    return { kind: 'unknown', message: 'Não foi possível confirmar a criação da votação.' };
  } catch { return { kind: 'unknown', message: 'Não foi possível confirmar a criação da votação. Verifique a sessão atual antes de tentar novamente.' }; }
}

export async function submitVote(sessionId: string, voterId: string, option: string): Promise<VoteResult> {
  let response: Response;
  try {
    response = await fetch(`/api/sessoes/${encodeURIComponent(sessionId)}/votos`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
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

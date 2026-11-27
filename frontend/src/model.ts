export type Code = 'A' | 'B' | 'C';
export type Route = '/admin' | '/investigation' | '/voting';
export interface Session {
  title: string;
  options: { code: Code; label: string; votes: number }[];
  duration: number;
  endsAt: number;
  updatedAt: number;
  voters: string[];
}
export function readStoredJson<T>(storage: Pick<Storage, 'getItem'>, key: string): T | null {
  try {
    const value = storage.getItem(key);
    return value === null ? null : JSON.parse(value) as T;
  } catch {
    return null;
  }
}
export function writeStoredJson(storage: Pick<Storage, 'setItem'>, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function isExpired(expiresAt: number, now = Date.now()): boolean {
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}
export function isSession(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<Session>;
  return typeof session.title === 'string'
    && Array.isArray(session.options)
    && session.options.length === codes.length
    && session.options.every(option => !!option && (option.code === 'A' || option.code === 'B' || option.code === 'C')
      && typeof option.label === 'string' && Number.isFinite(option.votes))
    && new Set(session.options.map(option => option.code)).size === codes.length
    && Number.isFinite(session.duration)
    && Number.isFinite(session.endsAt)
    && Number.isFinite(session.updatedAt)
    && Array.isArray(session.voters)
    && session.voters.every(voter => typeof voter === 'string');
}
export const codes: Code[] = ['A', 'B', 'C'];
export function sampleSession(now = Date.now()): Session {
  return {
    title: 'Escolha do tema do seminário de Sistemas Distribuídos',
    options: [
      { code: 'A', label: 'Consenso e tolerância a falhas com Raft', votes: 7 },
      { code: 'B', label: 'Mensageria assíncrona com RabbitMQ', votes: 11 },
      { code: 'C', label: 'Observabilidade e rastreamento distribuído', votes: 5 },
    ],
    duration: 15, endsAt: now + 15 * 60_000, updatedAt: now,
    voters: ['exemplo_aluno_1', 'exemplo_aluno_2'],
  };
}
export const normalize = (value: string) => value.trim().toLocaleLowerCase('pt-BR');
export function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return seconds >= 3600
    ? `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds % 3600 / 60))}:${pad(seconds % 60)}`
    : `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
export function routeFor(path: string): Route {
  const clean = path.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean === '/administrador') return '/admin';
  if (clean === '/voting' || clean === '/votacao') return '/voting';
  return '/investigation';
}

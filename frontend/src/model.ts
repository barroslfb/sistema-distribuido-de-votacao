export type Code = 'A' | 'B' | 'C';
export type Route = '/admin' | '/investigation' | '/voting';
export interface Session {
  id: string;
  title: string;
  options: { code: Code; label: string; votes: number }[];
  duration: number;
  endsAt: number;
  updatedAt: number;
  serverNow: number;
  receivedAt: number;
  status: 'em_andamento' | 'encerrada';
}
export const codes: Code[] = ['A', 'B', 'C'];
export const normalize = (value: string) => value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('pt-BR');
export function cpfDigits(value: string): string | null {
  if (!/^[0-9.\-\s]*$/.test(value)) return null;
  return value.replace(/[.\-\s]/g, '');
}
export function formatCpf(value: string): string {
  const digits = cpfDigits(value);
  if (digits === null || digits.length > 11) return value;
  return digits.replace(/^([0-9]{3})([0-9])/, '$1.$2')
    .replace(/^([0-9]{3})\.([0-9]{3})([0-9])/, '$1.$2.$3')
    .replace(/^([0-9]{3})\.([0-9]{3})\.([0-9]{3})([0-9])/, '$1.$2.$3-$4');
}
export function validCpf(value: string): boolean {
  const digits = cpfDigits(value);
  if (!digits || digits.length !== 11 || /^([0-9])\1{10}$/.test(digits)) return false;
  for (let position = 9; position <= 10; position++) {
    let sum = 0;
    for (let i = 0; i < position; i++) sum += Number(digits[i]) * (position + 1 - i);
    const remainder = (sum * 10) % 11;
    if (Number(digits[position]) !== (remainder === 10 ? 0 : remainder)) return false;
  }
  return true;
}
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
  if (clean === '/investigation' || clean === '/apuracao') return '/investigation';
  return '/voting';
}

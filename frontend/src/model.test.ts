import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { countdown, isExpired, isSession, normalize, readStoredJson, routeFor, sampleSession, writeStoredJson } from './model';

test('sessão demonstrativa possui três opções e 23 votos', () => {
  const session = sampleSession(0);
  assert.equal(session.options.length, 3);
  assert.equal(session.options.reduce((sum, option) => sum + option.votes, 0), 23);
  assert.equal(session.endsAt, 900000);
});
test('formata tempo e normaliza identificação', () => {
  assert.equal(countdown(61000), '01:01');
  assert.equal(countdown(3600000), '01:00:00');
  assert.equal(countdown(-1), '00:00');
  assert.equal(normalize(' ANA '), 'ana');
});
test('resolve rotas e aliases', () => {
  assert.equal(routeFor('/votacao/'), '/voting');
  assert.equal(routeFor('/administrador'), '/admin');
  assert.equal(routeFor('/inexistente'), '/investigation');
});
test('serialização persiste e recupera dados genéricos, com armazenamento indisponível tratado', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  const input = { message: 'hello', nested: [1, true] };
  assert.equal(writeStoredJson(storage, 'test', input), true);
  assert.deepEqual(readStoredJson(storage, 'test'), input);
  assert.equal(readStoredJson(storage, 'missing'), null);
  assert.equal(readStoredJson({ getItem: () => '{' }, 'bad'), null);
  assert.equal(writeStoredJson({ setItem: () => { throw new Error('quota'); } }, 'test', input), false);
});
test('expiração é determinística e rejeita timestamp inválido', () => {
  assert.equal(isExpired(100, 99), false);
  assert.equal(isExpired(100, 100), true);
  assert.equal(isExpired(Number.NaN, 0), true);
});
test('valida dados persistidos antes de usá-los como sessão', () => {
  const session = sampleSession(0);
  assert.equal(isSession(session), true);
  assert.equal(isSession({ ...session, endsAt: Number.NaN }), false);
  assert.equal(isSession({ ...session, options: [] }), false);
  assert.equal(isSession({ ...session, options: [session.options[0], session.options[0], session.options[2]] }), false);
  assert.equal(isSession(null), false);
});

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { countdown, cpfDigits, formatCpf, normalize, routeFor, validCpf } from './model';

test('formata tempo e normaliza identificação', () => {
  assert.equal(countdown(61000), '01:01');
  assert.equal(countdown(3600000), '01:00:00');
  assert.equal(countdown(-1), '00:00');
  assert.equal(normalize(' ANA '), 'ana');
  assert.equal(normalize('  Mensageria   ASSÍNCRONA '), normalize('mensageria assíncrona'));
});
test('valida CPF e formata sem aceitar caracteres inválidos', () => {
  assert.equal(validCpf('52998224725'), true);
  assert.equal(validCpf('529.982.247-25'), true);
  assert.equal(validCpf('529.982.247-24'), false);
  assert.equal(validCpf('111.111.111-11'), false);
  assert.equal(validCpf('5299822472'), false);
  assert.equal(validCpf('529982247250'), false);
  assert.equal(validCpf('52998224725x'), false);
  assert.equal(validCpf('５２９９８２２４７２５'), false);
  assert.equal(cpfDigits('529.982.247-25'), '52998224725');
  assert.equal(cpfDigits('52998224725x'), null);
  assert.equal(formatCpf('52998224725'), '529.982.247-25');
  assert.equal(formatCpf('529982'), '529.982');
  assert.equal(formatCpf('52998224725x'), '52998224725x');
  assert.equal(formatCpf('529982247250'), '529982247250');
});
test('resolve rotas e aliases', () => {
  assert.equal(routeFor('/votacao/'), '/voting');
  assert.equal(routeFor('/administrador'), '/admin');
  assert.equal(routeFor('/'), '/voting');
  assert.equal(routeFor('/apuracao'), '/investigation');
  assert.equal(routeFor('/investigation'), '/investigation');
  assert.equal(routeFor('/inexistente'), '/voting');
});

const assert = require('assert');
process.env.JWTENCRIPT = 'segredo-de-teste';
const jwt = require('jsonwebtoken');
const m = require('../src/services/emailLogin');

assert.strictEqual(m.normalizarEmail(' Ana@Gmail.com '), 'ana@gmail.com');
for (const ruim of ['', 'abc', 'a@b', 'a b@c.com']) assert.throws(() => m.normalizarEmail(ruim), (e) => e.codigo === 'email_invalido');

const p = m.lerToken(m.gerarToken({ email: 'a@b.com', nome: 'Ana', next: '//evil.com' }));
assert.deepStrictEqual([p.email, p.nome, p.next], ['a@b.com', 'Ana', '/flora']);
assert.throws(() => m.lerToken('lixo'), (e) => e.codigo === 'link_invalido');
// JWT de sessão (sem typ 'magic') não vale como link
assert.throws(() => m.lerToken(jwt.sign({ id: 1, email: 'a@b.com' }, process.env.JWTENCRIPT)), (e) => e.codigo === 'link_invalido');
assert.throws(() => m.lerToken(jwt.sign({ typ: 'magic', email: 'a@b.com' }, 'outro')), (e) => e.codigo === 'link_invalido');
assert.throws(() => m.lerToken(jwt.sign({ typ: 'magic', email: 'a@b.com' }, process.env.JWTENCRIPT, { expiresIn: -10 })), (e) => e.codigo === 'expirado');

assert.strictEqual(m.caminhoSeguro('/validacao'), '/validacao');
assert.strictEqual(m.caminhoSeguro('https://evil.com'), '/flora');
process.env.APP_URL = 'https://s.app/';
assert.strictEqual(m.montarLink({}, 'T'), 'https://s.app/auth/verificar?token=T');

m.limitar('x@y.com', '1.1.1.1');
assert.throws(() => m.limitar('x@y.com', '1.1.1.1'), (e) => e.codigo === 'muito_rapido');
console.log('emailLogin OK');

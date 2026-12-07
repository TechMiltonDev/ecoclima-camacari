// Erro de login com código curto (vai na URL /login?erro=<codigo>)
class ErroLogin extends Error {
  constructor(codigo) { super(codigo); this.codigo = codigo; }
}
module.exports = { ErroLogin };

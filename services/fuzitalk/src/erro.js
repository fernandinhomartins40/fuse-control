// Erro com mensagem pronta para a pessoa ler. O que não for Aviso vira "erro interno".
class Aviso extends Error {
  constructor(mensagem, status = 400, codigo) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
module.exports = { Aviso };

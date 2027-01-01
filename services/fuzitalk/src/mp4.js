const fs = require('node:fs/promises');

// Lê a duração de um MP4 ou MOV pelo cabeçalho (moov > mvhd). Devolve segundos, ou null se não for um vídeo válido.
async function duracao(arquivo) {
  const fh = await fs.open(arquivo, 'r');
  try {
    const { size } = await fh.stat();
    const procurar = async (inicio, fim, nome) => {
      const b = Buffer.alloc(16);
      for (let pos = inicio, voltas = 0; pos + 8 <= fim && voltas < 10000; voltas++) {
        const { bytesRead } = await fh.read(b, 0, 16, pos);
        if (bytesRead < 8) return null;
        let tam = b.readUInt32BE(0), cab = 8;
        if (tam === 1) { if (bytesRead < 16) return null; tam = Number(b.readBigUInt64BE(8)); cab = 16; }
        if (tam === 0) tam = fim - pos;
        if (tam < cab) return null;
        if (b.toString('latin1', 4, 8) === nome) return { inicio: pos + cab, fim: Math.min(pos + tam, fim) };
        pos += tam;
      }
      return null;
    };
    if (!(await procurar(0, Math.min(size, 4096), 'ftyp'))) return null;
    const moov = await procurar(0, size, 'moov');
    const mvhd = moov && await procurar(moov.inicio, moov.fim, 'mvhd');
    if (!mvhd) return null;
    const c = Buffer.alloc(32);
    const { bytesRead } = await fh.read(c, 0, 32, mvhd.inicio);
    if (bytesRead < 32) return null;
    const v1 = c[0] === 1;
    const escala = c.readUInt32BE(v1 ? 20 : 12);
    const total = v1 ? Number(c.readBigUInt64BE(24)) : c.readUInt32BE(16);
    return escala && total ? total / escala : null;
  } finally {
    await fh.close();
  }
}

module.exports = { duracao };

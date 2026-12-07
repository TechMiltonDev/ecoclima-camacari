// services/imgbb.js — envia a imagem ao ImgBB; só a URL pública vai para o banco.
const axios = require('axios');

class ErroUpload extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

const MAX_BYTES = 3 * 1024 * 1024; // limite da função Vercel é ~4,5 MB por requisição (base64 incha ~33%)

// Aceita data URL ou base64 puro; confere tamanho e assinatura (JPEG/PNG/WebP).
function validarImagem(entrada) {
  if (typeof entrada !== 'string' || entrada.length < 100) throw new ErroUpload('Imagem ausente ou inválida.', 400);
  const b64 = entrada.replace(/^data:image\/[a-zA-Z+.-]+;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new ErroUpload('Imagem em formato inválido.', 400);
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > MAX_BYTES) throw new ErroUpload('Imagem muito grande (máx. 3 MB).', 413);
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const png = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  if (!jpeg && !png && !webp) throw new ErroUpload('Envie uma imagem JPEG, PNG ou WebP.', 415);
  return { base64: b64, bytes: buf.length };
}

async function enviarImagem(base64, nome) {
  const key = process.env.IMGBB_API_KEY;
  if (!key) throw new ErroUpload('Upload de imagens não configurado (IMGBB_API_KEY).', 503);
  const body = new URLSearchParams();
  body.append('image', base64);
  if (nome) body.append('name', nome);
  try {
    const { data } = await axios.post('https://api.imgbb.com/1/upload', body, {
      params: { key }, timeout: 20000, maxBodyLength: Infinity,
    });
    if (!data?.success || !data.data?.url) throw new Error('resposta inesperada');
    const d = data.data;
    return { url: d.url, thumb: d.thumb?.url || d.medium?.url || d.display_url || d.url };
  } catch (e) {
    // não propaga o erro do axios: ele contém a URL com a chave da API
    console.error('Falha no ImgBB:', e.response?.status, e.response?.data?.error?.message || e.message);
    throw new ErroUpload('Não foi possível enviar a imagem agora. Tente novamente.', 502);
  }
}

module.exports = { enviarImagem, validarImagem, ErroUpload };

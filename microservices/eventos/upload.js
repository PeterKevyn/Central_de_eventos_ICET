const multer = require('multer');
const sharp = require('sharp');
const { HttpError } = require('../../utils/http');

function createImageUpload(field, maxBytes) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 1, fieldSize: 32768, parts: 2 },
  }).single(field);
  return (req, res, next) => {
    if (!req.is('multipart/form-data')) return next();
    return upload(req, res, (error) => {
      if (error) {
        const tooLarge = ['LIMIT_FILE_SIZE', 'LIMIT_FIELD_VALUE'].includes(error.code);
        return next(new HttpError(tooLarge ? 413 : 422,
          tooLarge ? 'ARQUIVO_MUITO_GRANDE' : 'DADOS_INVALIDOS', 'Confira os arquivos e campos enviados.'));
      }
      try {
        if (typeof req.body.dados !== 'string' || Object.keys(req.body).length !== 1) {
          throw new Error('Parte dados ausente');
        }
        req.body = JSON.parse(req.body.dados);
        return next();
      } catch {
        return next(new HttpError(400, 'REQUISICAO_INVALIDA', 'A parte dados deve conter um objeto JSON válido.'));
      }
    });
  };
}

async function validateImage(file) {
  if (!file) return null;
  const bytes = file.buffer;
  const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (!png && !jpeg) {
    throw new HttpError(415, 'FORMATO_IMAGEM_NAO_SUPORTADO', 'Envie uma imagem JPEG ou PNG.');
  }
  try {
    const image = sharp(bytes, { limitInputPixels: 20000000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!['jpeg', 'png'].includes(metadata.format)) throw new Error('Formato inválido');
    await image.stats();
    return { data: bytes, mime: metadata.format === 'jpeg' ? 'image/jpeg' : 'image/png' };
  } catch {
    throw new HttpError(422, 'IMAGEM_INVALIDA', 'A imagem está inválida ou excede o limite de 20 milhões de pixels.');
  }
}

module.exports = { createImageUpload, validateImage };

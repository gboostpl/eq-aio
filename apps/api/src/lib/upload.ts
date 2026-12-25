import { uploadMimeTypes } from '@eq/contracts';
import type { FastifyRequest } from 'fastify';
import { HttpError } from './http';
import { sniffMime } from './storage';

/** Jeden plik + pola tekstowe z multipart/form-data. */
export async function readUpload(request: FastifyRequest) {
  if (!request.isMultipart()) throw new HttpError(400, 'FILE_REQUIRED');
  const fields: Record<string, string> = {};
  let file: { data: Buffer; fileName: string; mime: string } | undefined;
  for await (const part of request.parts()) {
    if (part.type === 'field') {
      fields[part.fieldname] = String(part.value);
      continue;
    }
    const data = await part.toBuffer();
    const mime = sniffMime(data);
    if (!mime || !(uploadMimeTypes as readonly string[]).includes(mime)) {
      throw new HttpError(415, 'UNSUPPORTED_FILE');
    }
    const fileName = part.filename.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120) || 'plik';
    file = { data, fileName, mime };
  }
  if (!file) throw new HttpError(400, 'FILE_REQUIRED');
  return { file, fields };
}

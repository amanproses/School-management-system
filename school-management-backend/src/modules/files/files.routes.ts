import multer from 'multer';
import { z } from 'zod';
import { StoredFile } from '../../database/models/index.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { MAX_UPLOAD_BYTES, sendFile, uploadFile, type FileCategory } from './files.service.ts';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });
const categories = (StoredFile.getAttributes().category.validate as { isIn: [FileCategory[]] }).isIn[0];

export const fileRoutes = createRouter('/files');
const r = fileRoutes;
r.post('/', {
  access: 'school-member', reason: 'Each category checks its own upload permission in the service',
  query: z.object({ category: z.enum(categories as [FileCategory, ...FileCategory[]]) }), use: [upload.single('file')], status: 201,
}, ({ auth, query, req }) => uploadFile(auth, query.category, req.file));
r.get('/:id', { access: 'school-member', reason: 'Each category checks access to the record in the service', params: idParams }, ({ auth, params, res }) =>
  sendFile(auth, params.id, res));

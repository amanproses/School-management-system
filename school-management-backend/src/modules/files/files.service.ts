import type { Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { StoredFile } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { requireSchoolId } from '../../shared/context.ts';
import { badRequest, forbidden, found, notFound } from '../../shared/errors.ts';
import type { Permission } from '../../shared/rbac/catalogue.ts';
import { storage } from '../../shared/storage.ts';
import { uuid } from '../../shared/uuid.ts';

type FileRow = InstanceType<typeof StoredFile>;
export type FileCategory = FileRow['category'];
const MB = 1024 * 1024;
const images = ['image/jpeg', 'image/png', 'image/webp'];
const documents = [...images, 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};
interface Policy { types: string[]; maxBytes: number; upload: Permission[] }
/** Categories without an entry are created by the server only. */
const policies: Partial<Record<FileCategory, Policy>> = {
  logo: { types: images, maxBytes: 2 * MB, upload: ['school.update'] },
  photo: { types: images, maxBytes: 3 * MB, upload: ['student.create', 'student.update', 'employee.create', 'employee.update', 'teacher.create', 'admission.create'] },
  student_document: { types: documents, maxBytes: 10 * MB, upload: ['student.documents', 'admission.create'] },
  employee_document: { types: documents, maxBytes: 10 * MB, upload: ['employee.create', 'employee.update'] },
  homework: { types: documents, maxBytes: 15 * MB, upload: ['homework.create'] },
  submission: { types: documents, maxBytes: 15 * MB, upload: ['homework.submit'] },
  announcement: { types: documents, maxBytes: 10 * MB, upload: ['announcement.manage'] },
};
export const MAX_UPLOAD_BYTES = Math.max(...Object.values(policies).map((p) => p.maxBytes));

type AccessRule = (auth: AuthContext, file: FileRow) => boolean | Promise<boolean>;
/** Who may read a file besides its uploader. A category without a rule is readable only by its uploader. */
const accessRules = new Map<FileCategory, AccessRule>([['logo', () => true]]);
export const registerFileAccess = (category: FileCategory, rule: AccessRule) => void accessRules.set(category, rule);

export async function uploadFile(auth: AuthContext, category: FileCategory, file: { buffer: Buffer; originalname: string; size: number } | undefined) {
  const policy = policies[category];
  if (!policy) throw badRequest('This file category cannot be uploaded');
  if (!auth.canAny(policy.upload)) throw forbidden();
  if (!file?.size) throw badRequest('Choose a file to upload');
  if (file.size > policy.maxBytes) throw badRequest(`The file is larger than ${policy.maxBytes / MB} MB`);
  // The type comes from the file's bytes. The name and declared type can be anything.
  const detected = (await fileTypeFromBuffer(file.buffer))?.mime;
  if (!detected || !policy.types.includes(detected)) throw badRequest('This file type is not allowed');
  const base = path.basename(file.originalname, path.extname(file.originalname)).replace(/[^\p{L}\p{N}\p{M} ._-]/gu, '').trim().slice(0, 150) || 'file';
  return saveFile({ buffer: file.buffer, name: `${base}.${EXTENSION[detected]}`, mimeType: detected, category, uploadedBy: auth.userId });
}

export async function saveFile(input: { buffer: Buffer; name: string; mimeType: string; category: FileCategory; uploadedBy: string | null }) {
  const storageKey = `${requireSchoolId('files')}/${input.category}/${uuid()}.${EXTENSION[input.mimeType]}`;
  await storage.put(storageKey, input.buffer, input.mimeType);
  try {
    const row = await StoredFile.create({
      storageKey, originalName: input.name, mimeType: input.mimeType, size: input.buffer.length, category: input.category, uploadedBy: input.uploadedBy,
    });
    return { id: row.id, name: row.originalName, mimeType: row.mimeType, size: row.size };
  } catch (error) {
    await storage.remove(storageKey);
    throw error;
  }
}

export async function sendFile(auth: AuthContext, id: string, res: Response) {
  const file = found(await StoredFile.findByPk(id), 'File');
  const allowed = file.uploadedBy === auth.userId || (await accessRules.get(file.category)?.(auth, file));
  if (!allowed) throw notFound('File');
  const stream = await storage.get(file.storageKey);
  const disposition = images.includes(file.mimeType) || file.mimeType === 'application/pdf' ? 'inline' : 'attachment';
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', file.size);
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  await pipeline(stream, res);
}

import type { ErrorRequestHandler, RequestHandler } from 'express';
import { MulterError } from 'multer';
import { ForeignKeyConstraintError, UniqueConstraintError, ValidationError } from 'sequelize';
import { ZodError } from 'zod';
import { logger } from '../config/logger.ts';
import { AppError, badRequest, conflict, notFound } from '../shared/errors.ts';

function translate(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError)
    return new AppError(400, 'VALIDATION_ERROR', 'Some details need attention',
      error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  if (error instanceof UniqueConstraintError) return conflict('A record with these details already exists');
  if (error instanceof ForeignKeyConstraintError)
    return conflict(/delete or update/i.test(error.message) ? 'This record is in use and cannot be removed' : 'A linked record does not exist');
  if (error instanceof ValidationError)
    return new AppError(400, 'VALIDATION_ERROR', 'Some details need attention', error.errors.map((e) => ({ path: e.path, message: e.message })));
  if (error instanceof MulterError) return badRequest(error.code === 'LIMIT_FILE_SIZE' ? 'The file is too large' : 'The upload is not valid');
  const status = (error as { status?: unknown }).status;
  if (typeof status === 'number' && status >= 400 && status < 500) return new AppError(status, 'BAD_REQUEST', 'The request could not be read');
  return null;
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    logger.error({ err: error, requestId: req.id }, 'Failed after the response started');
    next(error);
    return;
  }
  const known = translate(error);
  if (!known) logger.error({ err: error, requestId: req.id }, 'Unhandled error');
  const e = known ?? new AppError(500, 'INTERNAL', 'Something went wrong. Please try again.');
  res.status(e.status).json({ success: false, error: { code: e.code, message: e.message, details: e.details, requestId: req.id } });
};
export const notFoundHandler: RequestHandler = () => {
  throw notFound('Endpoint');
};

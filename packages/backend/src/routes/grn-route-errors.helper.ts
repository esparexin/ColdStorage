import type { Response } from 'express';
import { sendInternalError } from '../utils/http-error.js';

export function handleGrnCreateError(res: Response, err: unknown, grnNumber?: string): void {
  const isMongoDuplicate =
    typeof err === 'object' && err !== null && 'code' in err && (err as { code: number }).code === 11000;
  const isAlreadyExists = err instanceof Error && err.message.includes('already exists');
  if (isMongoDuplicate || isAlreadyExists) {
    const errorMsg = isMongoDuplicate
      ? `GRN '${grnNumber ?? ''}' already exists for this facility.`
      : (err as Error).message;
    res.status(409).json({ error: errorMsg });
    return;
  }
  const message = err instanceof Error ? err.message : 'GRN creation failed';
  const isKnownClientError =
    message.startsWith('Hybrid ') ||
    message.includes('Hybrid ') ||
    message.includes('Hybrid rate') ||
    message.includes('not found') ||
    message.includes('inactive') ||
    message.includes('not registered') ||
    message.includes('does not belong') ||
    message.includes('do not match') ||
    message.includes('controller rate') ||
    message.includes('future') ||
    message.includes('exceeds permitted') ||
    message.includes('Financial Year');
  if (isKnownClientError) {
    res.status(400).json({ error: message });
    return;
  }
  sendInternalError(res, err, 'createGrn');
}

import { isValidAdminObjectId } from '../services/admin-object-id.server.service.mts';
/**
 * Module dependencies.
 */
import errorService from './../../../core/server/services/error.server.service.mts';
import textService from './../../../core/server/services/text.server.service.mts';
import sanitizeHtml from 'sanitize-html';
import mongoose, { type Types } from 'mongoose';

interface AdminNoteRecord {
  admin: Types.ObjectId | string;
  user: Types.ObjectId | string;
  note: string;
  date?: Date;
}

interface NoteRequest {
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  user?: { _id: Types.ObjectId | string };
}

interface NoteResponse {
  status(code: number): NoteResponse;
  send(body: unknown): unknown;
  json(body: unknown): unknown;
}

const AdminNote = mongoose.model<AdminNoteRecord>('AdminNote');

/**
 * Add notes to any user
 * @esmNamed
 */
export const addNote = async (
  req: NoteRequest,
  res: NoteResponse,
): Promise<unknown> => {
  const { userId, note } = req.body ?? {};
  if (typeof note !== 'string' || note.trim() === '') {
    return res.status(400).send({
      message: 'Empty note.',
    });
  }

  // Check that the user id is provided
  if (!isValidAdminObjectId(userId)) return errorService.sendInvalidId(res);

  try {
    const adminNoteItem = new AdminNote({
      admin: req.user!._id,
      note: sanitizeHtml(note, textService.sanitizeOptions),
      user: userId,
    });
    await adminNoteItem.save();
    res.send({
      message: 'Note saved.',
    });
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
};

/**
 * Read notes of a user
 * @esmNamed
 */
export const getNotes = async (
  req: NoteRequest & { query: Record<string, unknown> },
  res: NoteResponse,
): Promise<unknown> => {
  const userId: unknown = req.query.userId;

  // Check that the user id is provided
  if (!isValidAdminObjectId(userId)) return errorService.sendInvalidId(res);

  try {
    const items = await AdminNote.find({
      user: new mongoose.Types.ObjectId(userId),
    })
      .sort('-date')
      .populate({
        path: 'admin',
        select: 'username displayname',
      })
      .exec();
    res.json(items || []);
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
};
export default {
  addNote,
  getNotes,
};

import type { Request, Response } from 'express';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';

import {
  messageTemplateMaxLength,
  type MessageTemplates,
} from '../../shared/messages.ts';

const User = mongoose.model<{ messageTemplates?: MessageTemplates }>('User');
const templateText = z.string().max(messageTemplateMaxLength);
const templatesSchema = z.object({
  hosting: templateText,
  travelling: templateText,
});

type MemberRequest = Request & { user?: { _id: Types.ObjectId } };

export async function getMessageTemplates(req: MemberRequest, res: Response) {
  // The messages policy requires an authenticated member before these handlers.
  const user = await User.findById(req.user!._id)
    .select('+messageTemplates')
    .lean();
  const templates = user?.messageTemplates;
  res.set('Cache-Control', 'no-store').json({
    hosting: templates?.hosting ?? '',
    travelling: templates?.travelling ?? '',
  } satisfies MessageTemplates);
}

export async function saveMessageTemplates(req: MemberRequest, res: Response) {
  const parsed = templatesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Please enter valid message templates.' });
    return;
  }
  await User.updateOne(
    { _id: req.user!._id },
    { $set: { messageTemplates: parsed.data } },
  );
  res.status(204).end();
}

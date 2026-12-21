import mongoose from 'mongoose';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import { selectMember } from '../../../users/server/services/data-export-canonical.server.service.mts';
import type { ExperienceRecord } from '../models/experiences.server.model.mts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export const memberExperiences = {
  export: {
    section: 'experiences',
    read: async userId => {
      const experiences = await mongoose
        .model<ExperienceRecord>('Experience')
        .find({ userFrom: userId })
        .sort({ created: 1 })
        .populate('userTo', 'username displayName')
        .lean();
      return experiences.map(experience => {
        const interactions: Record<string, unknown> = isRecord(
          experience.interactions,
        )
          ? experience.interactions
          : {};
        return {
          _id: experience._id,
          created: experience.created,
          public: experience.public,
          interactions: {
            met: Boolean(interactions.met),
            guest: Boolean(interactions.guest),
            host: Boolean(interactions.host),
          },
          recommend: experience.recommend,
          ...(experience.feedbackPublic === undefined
            ? {}
            : { feedbackPublic: experience.feedbackPublic }),
          ...(experience.removedAt === undefined
            ? {}
            : { removedAt: experience.removedAt }),
          userTo: selectMember(experience.userTo),
        };
      });
    },
  },
} satisfies MemberDataProvider;

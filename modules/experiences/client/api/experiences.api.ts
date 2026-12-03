import { api, getErrorResponse } from '@trustroots/core/http-client';
import type {
  Experience,
  ExperienceMine,
  ExperienceCount,
  ExperienceCountRequest,
  CreateExperienceRequest,
  ExperienceUser,
} from '../../shared/experience';

export type { CreateExperienceRequest } from '../../shared/experience';

interface UserTarget {
  userTo: string;
  view?: 'pending-authored';
}

interface UserWith {
  userWith: string;
}

export async function readReplyRecipient(
  username: string,
): Promise<
  ExperienceUser & { displayName: string; ownExperience?: ExperienceMine }
> {
  return api.get<
    ExperienceUser & { displayName: string; ownExperience?: ExperienceMine }
  >(`/api/experiences/reply-recipient/${encodeURIComponent(username)}`);
}

/**
 * API request: create an experience
 * @param {object} experience - experience to save
 * @returns {object} - saved experience object, which includes the "response" to it if exists
 */
export async function create(
  experience: CreateExperienceRequest,
): Promise<ExperienceMine> {
  return api.post<ExperienceMine>('/api/experiences', experience);
}

/**
 * API request: read experiences shared with `userTo`;
 * sorted by `created` field starting from the most recent date
 *
 * @param {string} userTo - id of the user with whom the experiences were shared
 * @returns {array} - array of experience objects, which include the "responses" to them where exist
 */
export async function read({
  userTo,
  view,
}: UserTarget): Promise<Experience[]> {
  return api.get<Experience[]>('/api/experiences', {
    params: view ? { userTo, view } : { userTo },
  });
}

/**
 * API request: read the experience shared
 * - by the logged-in user with `userTo`
 * and
 * - by the `userTo` with the logged-in user
 *
 * @param {string} userWith - id of the user with whom the experience was shared
 * @returns {object} - experience object, where both experiences are returned
 * in an experience object with response. The `response` field is `null` if only
 * one party shared the experience, otherwise the "primary" experience is the one
 * shared by the logged-in user.
 */
export async function readMine({
  userWith,
}: UserWith): Promise<ExperienceMine | null> {
  const params = { userWith };
  try {
    return await api.get<ExperienceMine>('/api/my-experience', {
      params,
    });
  } catch (err: unknown) {
    if (getErrorResponse(err)?.status === 404) {
      return null;
    } else {
      throw err;
    }
  }
}

/**
 * API request: get count of experiences
 *
 * @param {string} userTo - id of the user with whom the experiences were shared
 * @returns {object} - Number of experiences as `{count: Int, hasPending: Bool}`
 */
export async function getCount(userTo: string): Promise<ExperienceCount> {
  try {
    const params: ExperienceCountRequest = { userTo };
    return await api.get<ExperienceCount>('/api/experiences/count', {
      params,
    });
  } catch {
    return { count: 0 };
  }
}

/**
 * API request: get one contact for whom the logged-in member can share an
 * experience.
 *
 * @returns {object|null} a minimal public member profile or null
 */
export async function getSuggestion(): Promise<Record<string, unknown> | null> {
  return api.get('/api/experiences/suggestion');
}

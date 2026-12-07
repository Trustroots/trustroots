import { api } from '@trustroots/core/http-client';

import type {
  AdminExperienceChangeDecision,
  AdminExperienceChangeDecisionResult,
  AdminExperienceChangeLink,
  AdminExperienceChangeRequest,
  AdminExperienceChangeSearchExperience,
} from '../../shared/admin-experience-change';

export async function findExperiences(
  username: string,
): Promise<AdminExperienceChangeSearchExperience[]> {
  return api.get<AdminExperienceChangeSearchExperience[]>(
    '/api/admin/experiences',
    { params: { username } },
  );
}

export async function issueLink(
  id: string,
  memberId: string,
): Promise<AdminExperienceChangeLink> {
  return api.post<AdminExperienceChangeLink>(
    `/api/admin/experiences/${id}/change-links`,
    { memberId },
  );
}

export async function listRequests(): Promise<AdminExperienceChangeRequest[]> {
  return api.get<AdminExperienceChangeRequest[]>(
    '/api/admin/experience-change-requests',
  );
}

export async function decide(
  id: string,
  decision: AdminExperienceChangeDecision,
): Promise<AdminExperienceChangeDecisionResult> {
  return api.post<AdminExperienceChangeDecisionResult>(
    `/api/admin/experience-change-requests/${id}/decision`,
    { decision },
  );
}

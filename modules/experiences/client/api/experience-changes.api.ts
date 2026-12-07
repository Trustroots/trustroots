import { api } from '@trustroots/core/http-client';

import type {
  ExperienceChangeAccess,
  ExperienceChangeRequestSummary,
  ExperienceChangeSubmissionResult,
  ExperienceChangeSubmission,
} from '../../shared/experience-change';

const base = (id: string): string => `/api/experiences/${id}`;

export async function readAccess(
  id: string,
  secret: string,
): Promise<ExperienceChangeAccess> {
  return api.get<ExperienceChangeAccess>(`${base(id)}/change-access`, {
    headers: { 'X-Experience-Change-Secret': secret },
  });
}

export async function readMine(
  id: string,
): Promise<ExperienceChangeRequestSummary | null> {
  return api.get<ExperienceChangeRequestSummary | null>(
    `${base(id)}/change-requests/mine`,
  );
}

export async function submit(
  id: string,
  secret: string,
  request: ExperienceChangeSubmission,
): Promise<ExperienceChangeSubmissionResult> {
  return api.post<ExperienceChangeSubmissionResult>(
    `${base(id)}/change-requests`,
    request,
    { headers: { 'X-Experience-Change-Secret': secret } },
  );
}

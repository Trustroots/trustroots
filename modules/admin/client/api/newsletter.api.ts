import { api } from '@trustroots/core/http-client';
import type { AxiosRequestConfig } from 'axios';

export interface NewsletterAudienceCriteria {
  circleIds: string[];
  latitude: string;
  locationText: string;
  longitude: string;
  radiusKm: string;
  sources: Array<'from' | 'hosting' | 'living'>;
}

export async function getNewsletterSubscribersCsv() {
  return api.get('/api/admin/newsletter-subscribers', {
    responseType: 'text',
  });
}

export async function getNewsletterCircleSubscribersCsv(circleId: string) {
  return api.get('/api/admin/newsletter-subscribers/circle', {
    params: { circleId },
    responseType: 'text',
  });
}

export async function previewNewsletterAudience(
  criteria: NewsletterAudienceCriteria,
) {
  return api.post('/api/admin/newsletter-subscribers/audience', {
    ...criteria,
    format: 'preview',
  });
}

export async function getNewsletterAudienceCsv(
  criteria: NewsletterAudienceCriteria,
) {
  return api.post(
    '/api/admin/newsletter-subscribers/audience',
    {
      ...criteria,
      format: 'csv',
    },
    {
      responseType: 'text',
    },
  );
}

export async function splitNewsletterSubscribers(
  newsletterCsvFile: File,
  requestOptions: AxiosRequestConfig = {},
) {
  const formData = new FormData();
  formData.append('newsletterCsv', newsletterCsvFile);

  return api.post('/api/admin/newsletter-subscribers/split', formData, {
    ...requestOptions,
    timeout: requestOptions.timeout ?? 120000,
    headers: {
      ...requestOptions.headers,
      'Content-Type': 'multipart/form-data',
      'X-Trustroots-Request': '1',
    },
  });
}

import { expect } from 'vitest';
import developmentConfig from './../../../../config/env/development.mts';
import productionConfig from './../../../../config/env/production.mts';
import testConfig from './../../../../config/env/test.mts';

describe('Umami configuration', function () {
  const scriptSrc = 'https://1p.trustroots.org/script.js';
  const developmentAndTestWebsiteId = '6c518160-cd10-4233-a3e4-4491ee387a01';
  const productionWebsiteId = '23ec0c85-2ebc-4d85-9063-c23d90b8ded1';

  it('uses the development and test website for non-production environments', function () {
    expect(developmentConfig.umami.scriptSrc).toBe(scriptSrc);
    expect(developmentConfig.umami.websiteId).toBe(developmentAndTestWebsiteId);
    expect(testConfig.umami.scriptSrc).toBe(scriptSrc);
    expect(testConfig.umami.websiteId).toBe(developmentAndTestWebsiteId);
  });

  it('keeps production analytics separate', function () {
    expect(productionConfig.umami.scriptSrc).toBe(scriptSrc);
    expect(productionConfig.umami.websiteId).toBe(productionWebsiteId);
    expect(productionConfig.umami.websiteId).not.toBe(
      developmentAndTestWebsiteId,
    );
  });
});

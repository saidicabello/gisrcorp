import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { URI } from 'otpauth';
import { createApp } from '../../server/app.mjs';

const password = 'A synthetic Playwright passphrase';

test('an unverified account can recover its link and submit a privacy request from Settings', async ({ page }) => {
  const email = `unverified-${randomUUID()}@example.test`;
  const registration = await page.request.post('/api/v1/auth/register', { data: { email, password, acceptedPolicy: true } });
  await expect(registration).toBeOK();
  const { verificationPath } = await registration.json();

  await page.goto('/studio/');
  await page.locator('#auth-open').click();
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-submit').click();

  const replacement = page.locator('#verification-link');
  await expect(replacement).toBeVisible();
  expect(await replacement.getAttribute('href')).not.toEqual(verificationPath);
  await replacement.click();
  await expect(page.locator('#header-balance')).toHaveText('10 créditos');
  await page.locator('#session-menu summary').click();
  await page.locator('#nav-settings').click();
  await page.locator('#privacy-action').selectOption('access');
  await page.locator('#privacy-form button[type=submit]').click();
  await expect(page.locator('#privacy-reference')).toHaveText(/· [a-f0-9-]{36}/);
  const revoked = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/revoke'));
  await page.locator('#revoke-sessions').click();
  expect((await revoked).status()).toBe(200);
});

test('an administrator signs in with MFA and can moderate, version prices and download a CSV', async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), 'gisrcorp-browser-admin-'));
  let now=Date.now();
  const app = await createApp({ databaseUrl: null, dataDir: directory, runWorker: false, staticRoot: process.env.TEST_STATIC_ROOT, authClock:()=>now });
  try {
    await once(app.server.listen(0, '127.0.0.1'), 'listening');
    const origin = `http://127.0.0.1:${app.server.address().port}`;
    const email = 'administrator@example.test';
    const totp = URI.parse(await app.auth.createAdministrator({ email, password }));

    const registration = await app.auth.register({ email: 'reporter@example.test', password, acceptedPolicy: true });
    const verification = new URL(registration.verificationPath, origin).searchParams.get('verify');
    const { user } = await app.auth.verify({ token: verification });
    const prompt = 'Deepfake ficticio para probar la bandeja de moderación';
    const job = await app.jobs.create(user.id, { prompt }, 'browser-admin-review-1');
    const reason = 'Una incidencia sintética de la demostración';
    const report = await app.jobs.report(user.id, job.id, reason);

    await page.goto(origin + '/studio/');
    await page.locator('#auth-open').click();
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.locator('#auth-mfa summary').click();
    await page.locator('#auth-totp').fill(totp.generate({timestamp:now}));
    await page.locator('#auth-submit').click();
    await page.locator('#nav-admin').click();
    await expect(page.locator('#review-jobs')).toContainText(prompt);
    await expect(page.locator('#admin-reports')).toContainText(reason);

    await page.locator('#review-jobs [data-action=reject-job]').click();
    await page.locator('#moderation-reason').fill('Rechazo en una prueba de la aplicación');
    await page.locator('#moderation-submit').click();
    await expect(page.locator('#review-jobs')).toContainText('No hay trabajos pendientes');
    expect((await app.jobs.get(user.id, job.id)).status).toBe('rejected');

    await page.locator('#admin-reports [data-action=close-report]').click();
    await page.locator('#moderation-reason').fill('Incidencia revisada en Chromium');
    const closed = page.waitForResponse(response => response.url().endsWith('/admin/moderation/reports/' + report.id));
    await page.locator('#moderation-submit').click();
    expect((await (await closed).json()).status).toBe('resolved');

    await page.locator('[data-action=edit-price][data-id=pen-10]').click();
    await page.locator('#pricing-credits').fill('11');
    await page.locator('#pricing-amount').fill('1200');
    await page.locator('#pricing-reason').fill('Precio simulado para la prueba');
    now+=30_000;
    await page.locator('#pricing-totp').fill(totp.generate({timestamp:now}));
    await page.locator('#pricing-submit').click();
    await expect(page.locator('#pricing-dialog')).not.toBeVisible();
    expect((await app.payments.packages()).find(item => item.id === 'pen-10')).toMatchObject({ credits: 11, amountMinor: 1200, version: 2 });

    const csv = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Descargar conciliación CSV' }).click();
    const csvPath = await (await csv).path();
    expect(await readFile(csvPath, 'utf8')).toContain('approved_amount_minor');

    const license = await page.request.get(origin + '/licenses/inter.txt');
    await expect(license).toBeOK();
    expect(await license.text()).toContain('SIL OPEN FONT LICENSE');
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

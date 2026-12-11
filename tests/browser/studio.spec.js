import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('the recovered home page opens the Studio in Spanish and its preferences persist', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Abrir estudio de video' }).click();
  await expect(page).toHaveURL(/\/studio\/$/);
  await expect(page.getByRole('heading', { name: 'Estudio de video', exact: true })).toBeVisible();
  await expect(page.locator('#quote-value')).toHaveText('5 créditos');

  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByRole('heading', { name: 'Video studio', exact: true })).toBeVisible();
  await expect(page.locator('#quote-value')).toHaveText('5 credits');
  await page.getByRole('button', { name: 'Use light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('heading', { name: 'Video studio', exact: true })).toBeVisible();
});

test('the home page and Studio fit mobile, tablet and desktop viewports', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/', '/studio/']) {
      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible();
      const viewport = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        window: window.innerWidth,
      }));
      expect(viewport.document, `${route} at ${width}px`).toBe(viewport.window);
    }
  }
});

test('a verified customer can generate, play and manage a private demo video and fund the demo wallet', async ({ page }) => {
  test.setTimeout(75_000);
  const browserErrors = [];
  const remoteRequests = [];
  await page.goto('/studio/');
  const localOrigin = new URL(page.url()).origin;
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).origin !== localOrigin) remoteRequests.push(request.url());
  });
  await page.reload();
  await expect(page.locator('#quote-value')).toHaveText('5 créditos');

  await page.locator('#auth-open').click();
  await page.locator('#auth-mode-register').click();
  await page.getByLabel('Correo electrónico', { exact: true }).fill(`browser-${randomUUID()}@example.test`);
  await page.getByLabel('Contraseña', { exact: true }).fill('Long demo passphrase 965');
  await page.locator('#auth-policy').check();
  await page.locator('#auth-submit').click();
  await page.getByRole('link', { name: 'Confirmar correo de prueba' }).click();
  await expect(page.locator('#header-balance')).toHaveText('10 créditos');

  await page.getByRole('button', { name: 'Usar ejemplo' }).click();
  await page.getByRole('radio', { name: '9:16', exact: true }).check();
  await expect(page.locator('#resolution')).toHaveText('720 × 1280');
  await page.locator('#generate').click();
  await expect(page.locator('#generation-dialog')).toBeVisible();
  await page.locator('#confirm-generate').click();
  await expect(page.locator('#preview-status')).toHaveText('Completado', { timeout: 30_000 });
  await expect(page.locator('#header-balance')).toHaveText('5 créditos');

  const video = page.getByLabel('Video simulado', { exact: true });
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate(element => [element.videoWidth, element.videoHeight])).toEqual([720, 1280]);
  const mediaUrl = await video.getAttribute('src');
  expect(mediaUrl).toMatch(/^\/api\/v1\/jobs\/[^/]+\/media$/);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-video').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.mp4$/);
  expect((await stat(await download.path())).size).toBeGreaterThan(5_000);

  await page.getByRole('link', { name: 'Biblioteca', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reportar un problema', exact: true }).click();
  await page.locator('#report-dialog').getByLabel('Motivo', { exact: true }).fill('Informe sintético de prueba del flujo de video.');
  await page.getByRole('button', { name: 'Enviar reporte', exact: true }).click();
  await expect(page.locator('#app-alert')).toHaveText('Reporte recibido.');
  await page.getByRole('button', { name: 'Reproducir', exact: true }).click();
  await expect.poll(() => video.evaluate(element => element.paused)).toBe(false);

  await page.getByRole('link', { name: 'Biblioteca', exact: true }).click();
  await page.getByRole('button', { name: 'Eliminar video', exact: true }).click();
  await page.getByRole('dialog', { name: 'Eliminar video' }).getByRole('button', { name: 'Eliminar video' }).click();
  await expect(page.locator('#library-jobs')).toContainText('Aún no hay videos de prueba.');
  expect((await page.request.get(mediaUrl)).status()).toBe(404);

  await page.getByRole('link', { name: 'Créditos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Créditos', exact: true })).toBeVisible();
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: '10 créditos', exact: true }) })
    .getByRole('button', { name: 'Crear pedido de prueba' }).click();
  await page.getByRole('button', { name: 'Confirmar simulación', exact: true }).click();
  await expect(page.locator('#wallet-available')).toHaveText('15');

  await page.locator('#session-menu summary').click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.locator('#auth-open')).toBeVisible();
  expect((await page.request.get(mediaUrl)).status()).toBe(401);
  expect(browserErrors).toEqual([]);
  expect(remoteRequests).toEqual([]);
});

test('the recovered image controls and floating dialog stay usable on desktop and mobile', async ({ page }) => {
  const notice = 'La generación todavía requiere conectar un proveedor.';
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('.vertical-carousel')).toHaveCount(3);
    await page.locator('#start-generate-btn').click();
    const settings = page.locator('#generator-section');
    await expect(settings).toBeVisible();
    await settings.locator('[data-ratio="16:9"]').click();
    await expect(settings.locator('#static-width')).toHaveValue('425');
    await expect(settings.locator('#static-height')).toHaveValue('239');
    await settings.locator('#static-generate-btn').click();
    await expect(settings.getByText(notice)).toBeVisible();

    await settings.getByRole('button', { name: 'Sacar a flotante' }).click();
    const floating = page.locator('.floating-generator');
    await expect(floating).toBeVisible();
    const bounds = await floating.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await floating.getByRole('button', { name: 'Generar Imagen' }).click();
    await expect(floating.getByRole('status')).toHaveText(notice);
    await floating.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(floating).toHaveCount(0);
  }
});

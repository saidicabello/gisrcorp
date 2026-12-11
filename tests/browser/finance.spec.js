import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('a customer opens a simulated recharge email and downloads its voucher on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `${randomUUID()}@example.test`;
  const registration = await page.request.post('/api/v1/auth/register', {
    data: { email, password: 'Synthetic browser finance passphrase', acceptedPolicy: true },
  });
  expect(registration.status()).toBe(201);
  const { verificationPath } = await registration.json();
  await page.goto(verificationPath);
  await expect(page.locator('#header-balance')).toHaveText('10 créditos');
  await page.locator('#nav-wallet').click();
  await expect(page.getByRole('heading', { name: 'Vouchers internos' })).toBeVisible();
  await page.getByRole('button', { name: 'Crear pedido de prueba' }).first().click();
  await page.getByLabel('Resultado simulado').selectOption('insufficient_funds');
  await page.getByRole('button', { name: 'Confirmar simulación' }).click();
  await expect(page.locator('#payment-orders')).toContainText('Fondos insuficientes');
  await expect(page.locator('#wallet-available')).toHaveText('10');
  await page.getByRole('button', { name: 'Crear pedido de prueba' }).first().click();
  await page.getByLabel('Método simulado').selectOption('demo-transfer');
  await page.getByLabel('Resultado simulado').selectOption('authentication');
  await page.getByRole('button', { name: 'Confirmar simulación' }).click();
  await expect(page.locator('#payment-orders')).toContainText('Autenticación adicional');
  await page.getByRole('button',{name:'Continuar simulación'}).click();
  await page.getByRole('button',{name:'Confirmar simulación'}).click();
  await expect(page.locator('#payment-orders')).toContainText('Autorizado, falta capturar');
  await expect(page.locator('#wallet-available')).toHaveText('10');
  await page.getByRole('button',{name:'Continuar simulación'}).click();
  await page.getByRole('button',{name:'Confirmar simulación'}).click();
  await expect(page.locator('#wallet-available')).toHaveText('20');
  await expect(page.locator('#voucher-list')).toContainText(/GISR-[\dA-F-]{36}/);
  await expect(page.locator('#voucher-list').getByRole('link', { name: 'Descargar PDF' })).toBeVisible();

  const confirmation = page.locator('#mail-list li').filter({ hasText: 'Recarga de créditos confirmada' });
  await expect.poll(async () => {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    return confirmation.textContent();
  }).toContain('Envío simulado');
  await confirmation.getByRole('button', { name: 'Ver correo' }).click();
  const modal = page.getByRole('dialog', { name: 'Recarga de créditos confirmada' });
  await expect(modal).toContainText(email);
  await expect(modal).toContainText('sin validez tributaria');
  const download = page.waitForEvent('download');
  await modal.getByRole('link', { name: 'Descargar PDF' }).click();
  const voucher = await download;
  expect(voucher.suggestedFilename()).toMatch(/^GISR-[\dA-F-]{36}\.pdf$/);
  expect((await readFile(await voucher.path())).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

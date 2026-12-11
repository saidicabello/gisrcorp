import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { URI } from 'otpauth';
import { createApp } from '../../server/app.mjs';

test('commercial demo shows typed credits, a 30-day calendar and private owner controls', async ({page})=>{
  const dataDir=await mkdtemp(join(tmpdir(),'gisrcorp-commercial-browser-'));
  const app=await createApp({ dataDir, databaseUrl:null, staticRoot:process.env.TEST_STATIC_ROOT, commercialEnabled:true, runWorker:false });
  try {
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    const base=`http://127.0.0.1:${app.server.address().port}`;
    const password='Synthetic commercial browser passphrase';
    const user=await app.auth.register({email:'cliente-demo@example.test',password,acceptedPolicy:true});
    const verified=await app.auth.verify({token:new URL(user.verificationPath,base).searchParams.get('verify')});
    const purchase=await app.payments.create(verified.user.id,{packageId:'membership-pro'},randomUUID());
    await app.payments.completeDemo(verified.user.id,purchase.id);
    const email='propietario-demo@example.test';
    const otp=URI.parse(await app.auth.createAdministrator({email,password}));
    const owner=await app.auth.login({email,password,totp:otp.generate({timestamp:Date.now()-30000})});
    await app.access.bootstrapOwner(owner.user.id);
    await page.setViewportSize({width:390,height:844});
    await page.context().addCookies([{name:'gis_session',value:verified.session,url:base,httpOnly:true}]);
    await page.goto(base+'/studio/#wallet');
    await expect(page.getByRole('heading',{name:'Membresía Pro',exact:true}).first()).toBeVisible();
    await expect(page.locator('.membership-day')).toHaveCount(30);
    await expect(page.locator('.membership-day').first()).toContainText('Priority 2/2');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    const screenshots=process.env.GISRCORP_EVIDENCE_DIR;
    if(screenshots) {await mkdir(screenshots,{recursive:true}); await page.screenshot({path:join(screenshots,'gisrcorp-membresia-movil.png')});}
    await page.locator('#nav-studio').click();
    await page.locator('#generation-credit-type').selectOption('priority');
    await page.locator('#duration-select').selectOption('10');
    await expect(page.locator('#quote-value')).toContainText('5 créditos');
    await expect(page.locator('#aspect-options input[value="3:2"]')).toHaveCount(0);
    await page.request.post(base+'/api/v1/auth/logout');
    await page.setViewportSize({width:1440,height:900});
    await page.goto(base+'/control/#settings');
    await page.getByLabel('Correo',{exact:true}).fill(email);
    await page.getByLabel('Contraseña',{exact:true}).fill(password);
    await page.getByLabel('Código TOTP',{exact:true}).fill(otp.generate());
    await page.getByRole('button',{name:'Iniciar sesión'}).click();
    await expect(page.getByRole('heading',{name:'Rentabilidad comercial · simulación'})).toBeVisible();
    await expect(page.getByText('Ventas reales deshabilitadas')).toBeVisible();
    if(screenshots) await page.screenshot({path:join(screenshots,'gisrcorp-control-comercial.png')});
    await page.getByRole('link',{name:'Seguridad',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Personal y permisos'})).toBeVisible();
    await page.getByLabel('Buscar por correo').fill('cliente-demo');
    await page.getByRole('button',{name:'Buscar',exact:true}).click();
    await expect(page.getByText('cliente-demo@example.test')).toBeVisible();
  } finally {await app.close(); await rm(dataDir,{recursive:true,force:true});}
});

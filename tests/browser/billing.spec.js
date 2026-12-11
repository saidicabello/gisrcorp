import { once } from 'node:events';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect,test } from '@playwright/test';
import { URI } from 'otpauth';
import { createApp } from '../../server/app.mjs';
import { appTransaction,openAppDatabase } from '../../server/database.mjs';
import { scenarioRule } from '../../server/billing-tax.mjs';

test('Studio issues a test invoice on mobile and Control shows the fiscal panel on desktop',async({page})=>{
  const dataDir=await mkdtemp(join(tmpdir(),'gis-billing-browser-'));
  const now=Date.now();
  const app=await createApp({dataDir,databaseUrl:null,staticRoot:process.env.TEST_STATIC_ROOT,runWorker:false});
  try {
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    const base='http://127.0.0.1:'+app.server.address().port;
    const email='billing-owner-browser@example.test',password='Synthetic billing browser passphrase';
    const authTotp=URI.parse(await app.auth.createAdministrator({email,password}));
    const owner=await app.auth.login({email,password,totp:authTotp.generate({timestamp:now-30_000})});
    await app.access.bootstrapOwner(owner.user.id);
    await app.auth.logout(owner.session);
    const db=await openAppDatabase(dataDir,{databaseUrl:null});
    try {
      const {createBilling}=await import('../../server/billing.mjs');
      const billing=await createBilling(db,{dataDir,demo:true});
      const profile=await appTransaction(db,()=>billing.config.save(owner.user.id,{
        purpose:'demo',ruc:'10000003579',entityType:'natural_business',fiscalName:'Emisor Sintético',tradeName:'GISRCORP de prueba',currencies:['PEN'],
      }));
      await appTransaction(db,async()=>{
        await billing.config.series({issuerId:profile.id,kind:'invoice',establishment:'DEMO',series:'TEST'});
        await billing.config.addRule(owner.user.id,{issuerId:profile.id,effectiveOn:'2024-01-01',source:'Escenario sintético',...scenarioRule});
      });
    } finally { await db.close(); }

    const registration=await page.request.post(base+'/api/v1/auth/register',{
      data:{email:'billing-client-browser@example.test',password,acceptedPolicy:true},
    });
    expect(registration.status()).toBe(201);
    const {verificationPath}=await registration.json();
    await page.setViewportSize({width:390,height:844});
    await page.goto(base+verificationPath);
    await expect(page.locator('#header-balance')).toHaveText('10 créditos');
    await page.locator('#nav-wallet').click();
    await page.getByRole('button',{name:'Crear pedido de prueba'}).first().click();
    const checkout=page.locator('#checkout-dialog');
    await checkout.getByRole('combobox',{name:'Tipo de comprobante'}).selectOption('invoice');
    await checkout.getByLabel('Nombre fiscal ficticio').fill('Comprador Sintético');
    await checkout.getByLabel('RUC de prueba').fill('20000003574');
    await checkout.getByText('Guardar perfil para la próxima compra').click();
    await checkout.getByRole('button',{name:'Confirmar simulación'}).click();
    await expect(page.locator('#wallet-available')).toHaveText('20');
    await app.billing.tick();
    await page.getByRole('button',{name:'Actualizar comprobantes'}).click();
    const documents=page.locator('#billing-list');
    await expect(documents).toContainText('Aceptado en simulación');
    await expect(documents.getByRole('link',{name:'Vista PDF'})).toBeVisible();
    const xml=await page.request.get(base+await documents.getByRole('link',{name:'Descargar XML de prueba'}).getAttribute('href'));
    await expect(xml).toBeOK();
    expect(await xml.text()).toContain('SIN VALIDEZ TRIBUTARIA');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    await page.locator('#session-menu summary').click();
    await page.getByRole('button',{name:'Cerrar sesión'}).click();

    await page.setViewportSize({width:1440,height:900});
    await page.goto(base+'/control/#tax');
    await page.getByLabel('Correo',{exact:true}).fill(email);
    await page.getByLabel('Contraseña',{exact:true}).fill(password);
    await page.getByLabel('Código TOTP',{exact:true}).fill(authTotp.generate());
    await page.getByRole('button',{name:'Iniciar sesión'}).click();
    await expect(page.getByRole('heading',{name:'Calculadora de escenarios RMT'})).toBeVisible();
    await page.getByLabel('UIT del ejercicio (céntimos)').fill('500000');
    await page.getByLabel('Ventas gravadas (céntimos)').fill('11800');
    await page.getByRole('button',{name:'Calcular escenario'}).click();
    await expect(page.getByText('S/ 18.00',{exact:true})).toBeVisible();
    await page.getByRole('link',{name:'Comprobantes',exact:true}).click();
    await page.getByRole('button',{name:'Ver comprobante'}).click();
    await expect(page.getByRole('dialog',{name:'Factura de prueba'})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('link',{name:'Configuración',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Configuración fiscal privada'})).toBeVisible();
    await page.getByRole('button',{name:'Crear perfil fiscal'}).click();
    await expect(page.getByRole('dialog',{name:'Crear perfil fiscal'})).toBeVisible();
  } finally {await app.close();await rm(dataDir,{recursive:true,force:true});}
});

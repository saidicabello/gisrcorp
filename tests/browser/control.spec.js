import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect,test } from '@playwright/test';
import { URI } from 'otpauth';
import { createApp } from '../../server/app.mjs';

test('the private Control portal works on desktop and mobile with an authenticated download', async ({page})=>{
  const dir=await mkdtemp(join(tmpdir(),'gisr-control-chromium-'));
  const now=Date.now();
  const app=await createApp({databaseUrl:null,dataDir:dir,staticRoot:process.env.TEST_STATIC_ROOT,runWorker:false,authClock:()=>now});
  try {
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    const origin='http://127.0.0.1:'+app.server.address().port;
    const email='control-browser@example.test', password='Synthetic Control browser password';
    const totp=URI.parse(await app.auth.createAdministrator({email,password}));
    const session=await app.auth.login({email,password,totp:totp.generate({timestamp:now-30_000})});
    await app.access.bootstrapOwner(session.user.id);
    await app.auth.logout(session.session);
    await page.goto(origin+'/control/');
    await expect(page.getByRole('heading',{name:'Acceso administrativo'})).toBeVisible();
    await page.getByLabel('Correo',{exact:true}).fill(email);
    await page.getByLabel('Contraseña',{exact:true}).fill(password);
    await page.getByLabel('Código TOTP',{exact:true}).fill(totp.generate({timestamp:now}));
    await page.getByRole('button',{name:'Iniciar sesión'}).click();
    await expect(page.getByRole('heading',{name:'Resumen general'})).toBeVisible();
    await page.getByRole('link',{name:'Contabilidad',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Libro de movimientos'})).toBeVisible();
    const downloading=page.waitForEvent('download');
    await page.getByRole('link',{name:'Asientos XLSX',exact:true}).click();
    const download=await downloading;
    expect(download.suggestedFilename()).toBe('gisrcorp-journal.xlsx');
    expect((await readFile(await download.path())).subarray(0,2).toString()).toBe('PK');
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('link',{name:'Tributación'}).click();
    await expect(page.getByRole('heading',{name:'Reglas tributarias preliminares'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    await page.getByRole('button',{name:'Cerrar sesión'}).click();
    await expect(page.getByRole('heading',{name:'Acceso administrativo'})).toBeVisible();
  } finally { await app.close(); await rm(dir,{recursive:true,force:true}); }
});

import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { createApp } from '../server/app.mjs';
import { runtimeOptions } from '../server/runtime-config.mjs';

const [operation,identity,path,...extra]=process.argv.slice(2);
if (!['bootstrap','recovery','rotate'].includes(operation) || !identity || !path || extra.length || !process.stdin.isTTY) {
  throw new Error('Usa una terminal interactiva: node scripts/control-admin.mjs bootstrap CORREO ARCHIVO_PRIVADO o recovery ID ARCHIVO_PRIVADO o rotate CORREO ARCHIVO_PRIVADO.');
}
const file=await open(path,'wx',0o600);
const prompt=createInterface({input:process.stdin,output:new Writable({write(_data,_encoding,done){done();}}),terminal:true});
try {
  const app=await createApp({...runtimeOptions(),runWorker:false});
  try {
    if (operation==='bootstrap') {
      process.stdout.write('Contraseña para el propietario (mínimo 12 caracteres): ');
      const password=await prompt.question('');
      process.stdout.write('\n');
      const uri=await app.auth.createAdministrator({email:identity,password});
      // The existing local account is explicitly verified by trusted provisioning.
      const secret=new URL(uri).searchParams.get('secret');
      const { URI } = await import('otpauth');
      const account=await app.auth.login({email:identity,password,totp:URI.parse(uri).generate({timestamp:Date.now()-30_000})});
      try {
        await app.access.bootstrapOwner(account.user.id);
        const codes=await app.access.recoveryCodes(account.user.id);
        await file.writeFile(['GISRCORP Control',identity,account.user.id,'Secreto TOTP: '+secret,'Códigos de recuperación:',...codes,''].join('\n'));
      } finally { await app.auth.logout(account.session); }
    } else if (operation==='rotate') {
      const password=randomBytes(24).toString('base64url');
      const {uri,codes}=await app.auth.rotateAdministrator(identity,password,app.access.rotateOwnerRecovery);
      await file.writeFile(['GISRCORP Control',identity,password,'Clave Base32: '+new URL(uri).searchParams.get('secret'),
        'SHA-1 · 6 cifras · 30 segundos','Códigos de recuperación:',...codes,''].join('\n'));
      await file.sync();
    } else {
      const codes=await app.access.recoveryCodes(identity);
      await file.writeFile(codes.join('\n')+'\n');
    }
    console.log('Archivo privado preparado. Transfiérelo únicamente a la persona autorizada.');
  } finally { await app.close(); }
} finally { prompt.close(); await file.close(); }

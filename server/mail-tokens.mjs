import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { constants, linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function localKey(dataDir, filename) {
  const path = join(dataDir, filename);
  const read = () => readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
  try {
    return read();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const temporary = join(dataDir, `.mail-key-${randomUUID()}`);
  try {
    writeFileSync(temporary, randomBytes(32), { flag: 'wx', mode: 0o600 });
    linkSync(temporary, path);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
  return read();
}

export function createMailTokens(dataDir, configuredKey, filename = 'mail-token.key') {
  if (configuredKey !== undefined && !/^[\w-]{43}$/.test(configuredKey)) {
    throw new TypeError('La clave de enlaces debe contener 32 bytes en base64url.');
  }
  const key = configuredKey ? Buffer.from(configuredKey, 'base64url') : localKey(dataDir,filename);
  if (key.length !== 32) throw new TypeError('La clave de enlaces debe contener 32 bytes.');
  return {
    seal(id, token) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(Buffer.from(id));
      const content = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), content]).toString('base64url');
    },
    open(id, envelope) {
      const sealed = Buffer.from(envelope, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(sealed.subarray(12, 28));
      return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

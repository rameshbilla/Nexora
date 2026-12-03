import { decryptBackup, encryptBackup } from './vault-backup';

// Made-up logins.
const logins = [{ title: 'Mail', username: 'me@example.com', password: 's3cret!', notes: '' }];

describe('vault backup', () => {
  it('round-trips with the right password and hides everything in the file', async () => {
    const file = await encryptBackup(logins, 'backup-pass-1');
    expect(file).not.toContain('Mail');
    expect(file).not.toContain('s3cret');
    expect(await decryptBackup(file, 'backup-pass-1')).toEqual(logins);
  });

  it('rejects a wrong password, a short password and non-backup files', async () => {
    const file = await encryptBackup(logins, 'backup-pass-1');
    await expect(decryptBackup(file, 'wrong-pass-1')).rejects.toThrow(/Wrong backup password/);
    await expect(encryptBackup(logins, 'short')).rejects.toThrow(/at least 8/);
    await expect(decryptBackup('{"hello":1}', 'backup-pass-1')).rejects.toThrow(/not a Nexora/);
  });
});

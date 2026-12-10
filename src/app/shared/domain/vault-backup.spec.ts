import { BackupCard, decryptBackup, encryptBackup, readBackup } from './vault-backup';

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

  it('carries card details, encrypted, and reads older files without cards', async () => {
    // Made-up test card.
    const cards: BackupCard[] = [{ accountId: 'a1', bank: 'HDFC Bank', last4: '1111', pub: { holder: 'TEST USER', expiry: '12/30', network: 'Visa' }, secrets: { number: '4111111111111111', cvv: '123', pin: '', mobilePin: '' } }];
    const file = await encryptBackup(logins, 'backup-pass-1', cards);
    expect(file).not.toContain('4111');
    expect(file).not.toContain('HDFC');
    expect(await readBackup(file, 'backup-pass-1')).toEqual({ logins, cards });
    const old = await encryptBackup(logins, 'backup-pass-1');
    expect((await readBackup(old, 'backup-pass-1')).cards).toEqual([]);
  });
});

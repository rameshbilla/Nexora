import { parseLogins } from './password-import';

// Made-up sample data only.
describe('parseLogins', () => {
  it('reads tab-separated title / label / login / password rows and skips the header', () => {
    const text = ['Version\t\tLogin ID\tPass word', 'Mail\t\tuser@example.com\tsecret1', 'Photos\tmy_handle\t9000000000\tsecret2', 'DB password\t\t\t$x@1$'].join('\n');
    expect(parseLogins(text)).toEqual([
      { title: 'Mail', username: 'user@example.com', password: 'secret1' },
      { title: 'Photos · my_handle', username: '9000000000', password: 'secret2' },
      { title: 'DB password', username: '', password: '$x@1$' },
    ]);
  });

  it('takes a lone value on the next line as the password of a row without one', () => {
    const text = 'Backup mail \t\tbackup@example.com\nsecret3\nFTP\t\tftp://10.0.0.2:2221';
    expect(parseLogins(text)).toEqual([
      { title: 'Backup mail', username: 'backup@example.com', password: 'secret3' },
      { title: 'FTP', username: 'ftp://10.0.0.2:2221', password: '' },
    ]);
  });

  it('handles 3-column tab rows, space / pipe separated rows and spaced e-mail typos', () => {
    expect(parseLogins('Shop\tme@example.com\tpw1')).toEqual([{ title: 'Shop', username: 'me@example.com', password: 'pw1' }]);
    expect(parseLogins('Bank  | 12345 | pw2')).toEqual([{ title: 'Bank', username: '12345', password: 'pw2' }]);
    expect(parseLogins('Mail\t\tme@example. com\tpw3')[0].username).toBe('me@example.com');
  });
});

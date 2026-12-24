/**
 * Real bank logos bundled in the app (public/brand/banks), keyed by BankBrand.key. They work
 * offline. `mark` says how to show the logo in a square icon: 'left' / 'right' crop to the
 * symbol at that end of the logo, 'fit' shows the whole logo, a percentage crops at that point.
 * `square` names a separate square file to use for the icon instead.
 */
export interface BankLogo {
  src: string;
  mark: 'left' | 'right' | 'fit' | `${number}%`;
  square?: string;
}

const L = (file: string, mark: BankLogo['mark'], square?: string): BankLogo => ({ src: `brand/banks/${file}`, mark, square: square ? `brand/banks/${square}` : undefined });

const LOGOS: Readonly<Record<string, BankLogo>> = {
  hdfc: L('hdfc.svg', 'left'),
  sbi: L('sbi.svg', 'fit'),
  sbicard: L('sbicard.svg', 'left', 'sbi.svg'),
  icici: L('icici.png', 'left'),
  axis: L('axis.svg', 'left'),
  kotak: L('kotak.svg', 'left'),
  pnb: L('pnb.svg', 'left'),
  bob: L('bob.svg', 'left'),
  canara: L('canara.svg', '46%'),
  union: L('union.svg', 'left'),
  idfc: L('idfc.svg', 'left'),
  yes: L('yes.svg', 'left'),
  indusind: L('indusind.svg', 'fit'),
  equitas: L('equitas.png', 'fit'),
  au: L('au.svg', 'left'),
  federal: L('federal.svg', 'fit'),
  idbi: L('idbi.svg', 'left'),
  boi: L('boi.png', 'fit'),
  indian: L('indian.png', 'fit'),
  central: L('central.png', 'left'),
  rbl: L('rbl.png', 'left'),
  bandhan: L('bandhan.svg', 'left'),
  hsbc: L('hsbc.svg', 'right'),
  sc: L('sc.svg', 'fit'),
  citi: L('citi.svg', 'fit'),
  amex: L('amex.svg', 'fit'),
  paytm: L('paytm.svg', 'fit'),
  phonepe: L('phonepe.svg', 'left'),
  airtel: L('airtel.svg', 'left'),
};

export function bankLogo(key: string | null | undefined): BankLogo | null {
  return (key && LOGOS[key]) || null;
}

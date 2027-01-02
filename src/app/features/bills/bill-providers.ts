import { BillType } from '../../shared/models/domain';

/** What the biller calls the number on the bill. */
export const REF_LABEL: Partial<Record<BillType, string>> = {
  electricity: 'Consumer / service number (USC, CA No.)',
  water: 'Consumer / CAN number',
  gas: 'Customer / BP number',
  internet: 'Account / customer ID',
  dth: 'Subscriber / customer ID',
  mobile_postpaid: 'Mobile or account number',
};

/** Common billers, suggested while typing. */
export const PROVIDERS: Partial<Record<BillType, string[]>> = {
  electricity: ['TSSPDCL', 'TSNPDCL', 'APSPDCL', 'APEPDCL', 'APCPDCL', 'BESCOM', 'MSEDCL (Mahavitaran)', 'TANGEDCO (TNEB)', 'KSEB', 'BSES Rajdhani', 'BSES Yamuna', 'Tata Power', 'Adani Electricity', 'CESC', 'WBSEDCL', 'TPDDL', 'PSPCL', 'UPPCL', 'Torrent Power'],
  water: ['HMWSSB', 'BWSSB', 'CMWSSB', 'Delhi Jal Board', 'MCGM Water'],
  gas: ['Bhagyanagar Gas', 'Mahanagar Gas', 'IGL', 'Gujarat Gas', 'Adani Total Gas', 'GAIL Gas'],
  internet: ['Airtel Xstream Fiber', 'JioFiber', 'ACT Fibernet', 'BSNL Bharat Fiber', 'Hathway', 'Excitel'],
  dth: ['Tata Play', 'Airtel Digital TV', 'Dish TV', 'd2h', 'Sun Direct'],
  mobile_postpaid: ['Airtel Postpaid', 'Jio Postpaid', 'Vi Postpaid', 'BSNL Postpaid'],
};

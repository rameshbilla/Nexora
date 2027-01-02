import { inject, Injectable, signal } from '@angular/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { blobToBase64, deliverFile, isShareCancel, shareFile } from '../../core/native/file-export';
import { isNative } from '../../core/native/platform';
import { ToastService } from '../../core/ui/toast.service';
import { ChitView } from '../../shared/domain/chit-group';
import { LoanStatement, PortalAgreement, PortalCustomer, PortalLoan, RentStatement } from '../../shared/domain/portal';
import type { IssuedReceipt, PdfLang } from './portal-pdf';

export type FileAction = 'save' | 'share';
const LANG_KEY = 'nx.receipt.lang';

/** Makes receipt and statement PDFs on the phone, and saves or shares them. */
@Injectable({ providedIn: 'root' })
export class PortalFilesService {
  private readonly toast = inject(ToastService);
  readonly busy = signal(false);
  readonly lang = signal<PdfLang>(readLang());

  setLang(l: PdfLang): void {
    this.lang.set(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* private mode: kept until the app closes */
    }
  }

  receipt(r: IssuedReceipt, how: FileAction): Promise<void> {
    return this.make(how, `Nexora-${r.receipt_no}`, async () => (await import('./portal-pdf')).receiptPdf(r, this.lang()));
  }

  rentStatement(c: PortalCustomer, ag: PortalAgreement, s: RentStatement, how: FileAction): Promise<void> {
    return this.make(how, `Nexora-Rent-${ag.unit.code}-${s.from}-to-${s.to}`, async () => (await import('./portal-pdf')).rentStatementPdf(c, ag, s));
  }

  loanStatement(c: PortalCustomer, loan: PortalLoan, s: LoanStatement, how: FileAction): Promise<void> {
    return this.make(how, `Nexora-Loan-${loan.record.id.slice(0, 8)}-${s.from}-to-${s.to}`, async () => (await import('./portal-pdf')).loanStatementPdf(c, loan, s));
  }

  chitStatement(v: ChitView, owner: string, how: FileAction): Promise<void> {
    return this.make(how, `Nexora-Chit-${v.chit.group.code}`, async () => (await import('./portal-pdf')).chitStatementPdf(v, owner));
  }

  private async make(how: FileAction, name: string, build: () => Promise<Blob>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const file = `${name.replace(/[^\w.-]+/g, '_')}.pdf`;
      const pdf = await build();
      if (how === 'share') await shareFile(pdf, file, 'application/pdf');
      else await this.save(pdf, file);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not make the PDF. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  /** On the phone: Documents/Nexora. Where Android does not allow that, the save-or-share sheet. */
  private async save(pdf: Blob, file: string): Promise<void> {
    if (isNative()) {
      try {
        await Filesystem.writeFile({ path: `Nexora/${file}`, data: await blobToBase64(pdf), directory: Directory.Documents, recursive: true });
        await this.toast.show(`Saved in Documents/Nexora: ${file}`, 'success');
        return;
      } catch {
        /* no storage permission (older Android) */
      }
    }
    await deliverFile(pdf, file, 'application/pdf');
    if (!isNative()) await this.toast.show('PDF downloaded', 'success');
  }
}

function readLang(): PdfLang {
  try {
    return localStorage.getItem(LANG_KEY) === 'te' ? 'te' : 'en';
  } catch {
    return 'en';
  }
}

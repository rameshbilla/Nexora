import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { TableName } from '../../shared/models/domain';
import { DataGateway } from '../data/data-gateway';
import { Collection } from './collection';

/**
 * One Collection per table. Feature services read these signals and add business rules;
 * components read feature services. Realtime changes trigger a debounced refresh.
 */
@Injectable({ providedIn: 'root' })
export class DataStore {
  private readonly gw = inject(DataGateway);
  private readonly destroyRef = inject(DestroyRef);
  private realtimeStarted = false;

  readonly messages = new Collection(this.gw, 'messages', { orderBy: 'received_at' });
  readonly otpCodes = new Collection(this.gw, 'otp_codes', { orderBy: 'received_at' });
  readonly accounts = new Collection(this.gw, 'connected_accounts', { orderBy: 'created_at' });
  readonly bankAccounts = new Collection(this.gw, 'bank_accounts', { orderBy: 'created_at' });
  readonly categories = new Collection(this.gw, 'transaction_categories', { orderBy: 'name', ascending: true });
  readonly transactions = new Collection(this.gw, 'transactions', { orderBy: 'txn_at' });
  readonly bills = new Collection(this.gw, 'bills', { orderBy: 'due_date', ascending: true });
  readonly billPayments = new Collection(this.gw, 'bill_payments', { orderBy: 'paid_at' });
  // Bills Manager.
  readonly billCategories = new Collection(this.gw, 'bill_categories', { orderBy: 'sort_order', ascending: true });
  readonly billTemplates = new Collection(this.gw, 'recurring_bill_templates', { orderBy: 'created_at', ascending: true });
  readonly billEntries = new Collection(this.gw, 'bill_daily_entries', { orderBy: 'entry_date' });
  readonly policies = new Collection(this.gw, 'insurance_policies', { orderBy: 'created_at' });
  readonly loans = new Collection(this.gw, 'loans', { orderBy: 'created_at' });
  readonly subscriptions = new Collection(this.gw, 'subscriptions', { orderBy: 'next_renewal', ascending: true });
  readonly expenses = new Collection(this.gw, 'expenses', { orderBy: 'spent_on' });
  readonly budgets = new Collection(this.gw, 'budgets', { orderBy: 'created_at' });
  readonly goals = new Collection(this.gw, 'savings_goals', { orderBy: 'created_at' });
  readonly rules = new Collection(this.gw, 'automation_rules', { orderBy: 'created_at' });
  readonly netWorthItems = new Collection(this.gw, 'net_worth_items', { orderBy: 'created_at' });
  readonly reminders = new Collection(this.gw, 'reminders', { orderBy: 'remind_at', ascending: true });
  readonly notifications = new Collection(this.gw, 'notifications', { orderBy: 'sent_at' });
  readonly documents = new Collection(this.gw, 'documents', { orderBy: 'created_at' });
  readonly warranties = new Collection(this.gw, 'warranty_products', { orderBy: 'created_at' });
  readonly warrantyCoverages = new Collection(this.gw, 'warranty_coverages', { orderBy: 'expiry_date' });
  readonly warrantyDocuments = new Collection(this.gw, 'warranty_documents', { orderBy: 'created_at' });
  readonly warrantyServices = new Collection(this.gw, 'warranty_service_history', { orderBy: 'service_date' });
  readonly warrantyClaims = new Collection(this.gw, 'warranty_claims', { orderBy: 'claim_date' });
  readonly vaultPersons = new Collection(this.gw, 'vault_persons', { orderBy: 'created_at', ascending: true });
  readonly vaultCategories = new Collection(this.gw, 'vault_categories', { orderBy: 'name', ascending: true });
  readonly vaultTags = new Collection(this.gw, 'vault_tags', { orderBy: 'name', ascending: true });
  readonly vaultEntities = new Collection(this.gw, 'vault_entities', { orderBy: 'created_at' });
  readonly vaultDocuments = new Collection(this.gw, 'vault_documents', { orderBy: 'created_at' });
  readonly vaultSources = new Collection(this.gw, 'vault_document_sources', { orderBy: 'created_at', ascending: true });
  readonly vaultDocTags = new Collection(this.gw, 'vault_document_tags', { orderBy: 'created_at' });
  readonly noteFolders = new Collection(this.gw, 'note_folders', { orderBy: 'name', ascending: true });
  readonly notes = new Collection(this.gw, 'notes', { orderBy: 'edited_at' });
  readonly noteAttachments = new Collection(this.gw, 'note_attachments', { orderBy: 'created_at' });
  // Finance manager: chit funds, lending & borrowing, bank interest, receipts.
  readonly chitFunds = new Collection(this.gw, 'chit_funds', { orderBy: 'start_date' });
  readonly chitInstallments = new Collection(this.gw, 'chit_installments', { orderBy: 'due_date', ascending: true });
  readonly lendingRecords = new Collection(this.gw, 'lending_records', { orderBy: 'start_date' });
  readonly lendingRates = new Collection(this.gw, 'lending_rate_changes', { orderBy: 'effective_date', ascending: true });
  readonly lendingPayments = new Collection(this.gw, 'lending_payments', { orderBy: 'paid_on' });
  readonly interestAccounts = new Collection(this.gw, 'interest_accounts', { orderBy: 'created_at', ascending: true });
  readonly interestEntries = new Collection(this.gw, 'bank_interest_entries', { orderBy: 'entry_date' });
  readonly financeAttachments = new Collection(this.gw, 'finance_attachments', { orderBy: 'created_at' });
  readonly calendarEvents = new Collection(this.gw, 'calendar_events', { orderBy: 'start_date', ascending: true });
  readonly eventExceptions = new Collection(this.gw, 'calendar_event_exceptions', { orderBy: 'occurrence_date', ascending: true });
  // Smart Links. Categories include removed ones so links that kept them still show the name.
  readonly smartLinkCategories = new Collection(this.gw, 'smart_link_categories', { orderBy: 'sort_order', ascending: true, includeDeleted: true });
  readonly smartLinks = new Collection(this.gw, 'smart_links', { orderBy: 'created_at' });
  readonly tasks = new Collection(this.gw, 'tasks', { orderBy: 'created_at' });
  readonly taskCompletions = new Collection(this.gw, 'task_completions', { orderBy: 'completed_at' });
  readonly cardEmis = new Collection(this.gw, 'card_emis', { orderBy: 'first_emi_date', ascending: true });
  // Rental Manager (history is kept: lists include ended agreements, reversed payments).
  readonly rentalProperties = new Collection(this.gw, 'rental_properties', { orderBy: 'created_at', ascending: true });
  readonly rentalUnits = new Collection(this.gw, 'rental_units', { orderBy: 'created_at', ascending: true });
  readonly rentalTenants = new Collection(this.gw, 'rental_tenants', { orderBy: 'created_at', ascending: true });
  readonly rentalAgreements = new Collection(this.gw, 'rental_agreements', { orderBy: 'start_date' });
  readonly rentRevisions = new Collection(this.gw, 'rental_rent_revisions', { orderBy: 'effective_date', ascending: true });
  readonly agreementTenants = new Collection(this.gw, 'rental_agreement_tenants', { orderBy: 'occupancy_start', ascending: true });
  readonly rentDues = new Collection(this.gw, 'rental_rent_dues', { orderBy: 'period_start', ascending: true });
  readonly rentPayments = new Collection(this.gw, 'rental_payments', { orderBy: 'payment_date' });
  readonly paymentAllocations = new Collection(this.gw, 'rental_payment_allocations', { orderBy: 'created_at', ascending: true });
  readonly rentalAudit = new Collection(this.gw, 'rental_audit_log', { orderBy: 'created_at' });
  // Medicine Manager.
  readonly medicineCategories = new Collection(this.gw, 'medicine_categories', { orderBy: 'category_name', ascending: true });
  readonly medicines = new Collection(this.gw, 'medicine_master', { orderBy: 'created_at' });
  readonly medicineSources = new Collection(this.gw, 'medicine_sources', { orderBy: 'created_at' });
  readonly medicineStock = new Collection(this.gw, 'user_medicine_inventory', { orderBy: 'expiry_date', ascending: true });
  readonly medicineReminders = new Collection(this.gw, 'medicine_reminders', { orderBy: 'reminder_date', ascending: true });
  /** EMIs the user marked paid / not paid by hand (one row per loan instalment). */
  readonly emiPayments = new Collection(this.gw, 'emi_payments', { orderBy: 'due_date', ascending: true });

  private readonly all = [
    this.messages,
    this.otpCodes,
    this.accounts,
    this.bankAccounts,
    this.categories,
    this.transactions,
    this.bills,
    this.billPayments,
    this.billCategories,
    this.billTemplates,
    this.billEntries,
    this.policies,
    this.loans,
    this.emiPayments,
    this.subscriptions,
    this.expenses,
    this.budgets,
    this.goals,
    this.rules,
    this.netWorthItems,
    this.reminders,
    this.notifications,
    this.documents,
    this.warranties,
    this.warrantyCoverages,
    this.warrantyDocuments,
    this.warrantyServices,
    this.warrantyClaims,
    this.vaultPersons,
    this.vaultCategories,
    this.vaultTags,
    this.vaultEntities,
    this.vaultDocuments,
    this.vaultSources,
    this.vaultDocTags,
    this.noteFolders,
    this.notes,
    this.noteAttachments,
    this.chitFunds,
    this.chitInstallments,
    this.lendingRecords,
    this.lendingRates,
    this.lendingPayments,
    this.interestAccounts,
    this.interestEntries,
    this.financeAttachments,
    this.calendarEvents,
    this.eventExceptions,
    this.smartLinkCategories,
    this.smartLinks,
    this.tasks,
    this.taskCompletions,
    this.cardEmis,
    this.rentalProperties,
    this.rentalUnits,
    this.rentalTenants,
    this.rentalAgreements,
    this.rentRevisions,
    this.agreementTenants,
    this.rentDues,
    this.rentPayments,
    this.paymentAllocations,
    this.rentalAudit,
    this.medicineCategories,
    this.medicines,
    this.medicineSources,
    this.medicineStock,
    this.medicineReminders,
  ] as const;

  /** Loads the tables that the Home dashboard needs. */
  loadCore(force = false): Promise<unknown> {
    return Promise.all(
      [this.transactions, this.bankAccounts, this.bills, this.billPayments, this.policies, this.loans, this.subscriptions, this.expenses, this.notifications].map((c) =>
        c.load(force),
      ),
    );
  }

  refreshAll(): Promise<unknown> {
    return Promise.all(this.all.map((c) => c.load(true)));
  }

  /** Subscribes to Supabase Realtime for tables written by background jobs. */
  startRealtime(): void {
    if (this.realtimeStarted) return;
    this.realtimeStarted = true;
    const watched: Array<[TableName, Collection<TableName>]> = [
      ['messages', this.messages as Collection<TableName>],
      ['transactions', this.transactions as Collection<TableName>],
      ['bills', this.bills as Collection<TableName>],
      ['bill_payments', this.billPayments as Collection<TableName>],
      ['otp_codes', this.otpCodes as Collection<TableName>],
      ['notifications', this.notifications as Collection<TableName>],
      // Calendar sources (published in migration 0012): due dates update on every device.
      ['insurance_policies', this.policies as Collection<TableName>],
      ['loans', this.loans as Collection<TableName>],
      ['subscriptions', this.subscriptions as Collection<TableName>],
      ['reminders', this.reminders as Collection<TableName>],
      ['bank_accounts', this.bankAccounts as Collection<TableName>],
    ];
    for (const [table, col] of watched) {
      this.gw
        .changes(table)
        .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          if (col.status() !== 'idle') void col.load(true);
        });
    }
  }

  reset(): void {
    this.all.forEach((c) => c.reset());
  }
}

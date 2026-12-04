-- Loan against property and insurance loans (e.g. a home-loan package with three EMIs from one lender).
alter table public.loans drop constraint if exists loans_loan_type_check;
alter table public.loans add constraint loans_loan_type_check
  check (loan_type in ('personal', 'home', 'property', 'insurance', 'vehicle', 'education', 'gold', 'other'));

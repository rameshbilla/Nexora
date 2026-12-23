-- Vehicle registration number for warranties in the Vehicle category (e.g. "TS09AB1234").
alter table public.warranty_products
  add column if not exists vehicle_number text not null default ''
    check (char_length(vehicle_number) <= 20);

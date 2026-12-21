-- Store verified tenant contact/location details and confirmed viewing schedules.
-- Run this in the Supabase SQL Editor after migrations 001-013.

alter table public.viewings
  add column if not exists tenant_name text,
  add column if not exists tenant_email text,
  add column if not exists tenant_phone text,
  add column if not exists tenant_city text,
  add column if not exists tenant_state text,
  add column if not exists scheduled_date date,
  add column if not exists scheduled_time text;

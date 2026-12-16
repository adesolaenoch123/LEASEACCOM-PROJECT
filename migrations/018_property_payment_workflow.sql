alter table public.properties
  add column if not exists service_charge numeric not null default 0,
  add column if not exists caution_fee numeric not null default 0,
  add column if not exists agency_fee numeric not null default 0,
  add column if not exists legal_fee numeric not null default 0,
  add column if not exists other_fees numeric not null default 0,
  add column if not exists availability_status text not null default 'available';

alter table public.properties
  drop constraint if exists properties_availability_status_check;
alter table public.properties
  add constraint properties_availability_status_check
  check (availability_status in ('available', 'rented', 'sold'));

create index if not exists properties_availability_status_idx
  on public.properties(availability_status);

drop policy if exists "properties_public_live" on public.properties;
create policy "properties_public_live" on public.properties
  for select using (
    (availability_status = 'available' and verification_status = 'approved')
    or owner_id = auth.uid()
    or coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'admin'
  );

drop policy if exists properties_public_read on public.properties;
create policy properties_public_read on public.properties
  for select using (
    (availability_status = 'available'
      and (verification_status = 'approved' or listing_status in ('approved', 'live', 'active')))
    or owner_id = auth.uid()
    or public.is_admin()
  );

create or replace function public.prevent_untrusted_availability_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.availability_status is distinct from old.availability_status
     and coalesce(auth.role(), '') <> 'service_role'
     and not public.is_admin() then
    raise exception 'Only trusted services can change property availability';
  end if;
  return new;
end;
$$;

drop trigger if exists properties_protect_availability on public.properties;
create trigger properties_protect_availability
  before update on public.properties
  for each row execute function public.prevent_untrusted_availability_change();

create table if not exists public.property_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.profiles(id) on delete restrict,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  property_id text not null references public.properties(id) on delete restrict,
  purpose text not null check (purpose in ('rent', 'sale')),
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  reference text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'expired', 'refund_pending', 'refunded')),
  authorization_url text,
  paystack_transaction_id bigint,
  expires_at timestamptz not null,
  paid_at timestamptz,
  refund_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists property_payments_one_pending_per_property
  on public.property_payments(property_id)
  where status = 'pending';
create index if not exists property_payments_tenant_created_idx
  on public.property_payments(tenant_id, created_at desc);
create index if not exists property_payments_owner_created_idx
  on public.property_payments(owner_id, created_at desc);

alter table public.property_payments enable row level security;
drop policy if exists property_payments_participants_read on public.property_payments;
create policy property_payments_participants_read on public.property_payments
  for select to authenticated
  using (auth.uid() = tenant_id or auth.uid() = owner_id or public.is_admin());

create or replace function public.create_property_payment_intent(
  p_tenant_id uuid,
  p_property_id text,
  p_reference text,
  p_amount_kobo bigint,
  p_purpose text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  property_row public.properties%rowtype;
  payment_row public.property_payments%rowtype;
  property_purpose text;
  expected_amount_kobo bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service access required';
  end if;

  if p_reference is null or length(trim(p_reference)) < 12 then
    raise exception 'Invalid payment reference';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '30 minutes' then
    raise exception 'Invalid payment expiration';
  end if;

  select * into property_row
  from public.properties
  where id = p_property_id
  for update;
  if not found or property_row.verification_status <> 'approved'
     or property_row.availability_status <> 'available' then
    raise exception 'Property is not available for payment';
  end if;
  if property_row.owner_id = p_tenant_id then
    raise exception 'Owners cannot pay for their own property';
  end if;

  property_purpose := lower(trim(coalesce(property_row.purpose, '')));
  if property_purpose in ('rent', 'rental') then
    property_purpose := 'rent';
  elsif property_purpose in ('sale', 'buy', 'purchase', 'for sale') then
    property_purpose := 'sale';
  else
    raise exception 'Only rental and sale listings can be paid online';
  end if;
  if p_purpose <> property_purpose then
    raise exception 'Property purpose changed; refresh and try again';
  end if;

  expected_amount_kobo := round((
    coalesce(property_row.price, 0)
    + coalesce(property_row.service_charge, 0)
    + coalesce(property_row.caution_fee, 0)
    + coalesce(property_row.agency_fee, 0)
    + coalesce(property_row.legal_fee, 0)
    + coalesce(property_row.other_fees, 0)
  ) * 100)::bigint;
  if expected_amount_kobo <= 0 or p_amount_kobo <> expected_amount_kobo then
    raise exception 'Payment amount does not match the current property price and confirmed fees';
  end if;

  update public.property_payments
  set status = 'expired', updated_at = now()
  where property_id = p_property_id
    and status = 'pending'
    and expires_at <= now();

  if exists (
    select 1 from public.property_payments
    where property_id = p_property_id and status = 'pending'
  ) then
    raise exception 'Another checkout is already in progress for this property';
  end if;

  insert into public.property_payments (
    tenant_id, owner_id, property_id, purpose, amount_kobo, reference, expires_at
  ) values (
    p_tenant_id, property_row.owner_id, property_row.id, property_purpose,
    expected_amount_kobo, p_reference, p_expires_at
  ) returning * into payment_row;

  return to_jsonb(payment_row);
end;
$$;

create or replace function public.fulfill_property_payment(
  p_reference text,
  p_amount_kobo bigint,
  p_currency text,
  p_transaction_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  payment_row public.property_payments%rowtype;
  property_row public.properties%rowtype;
  target_availability text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service access required';
  end if;

  select * into payment_row
  from public.property_payments
  where reference = p_reference
  for update;
  if not found then
    raise exception 'Payment reference not found';
  end if;

  if payment_row.status = 'paid' then
    select * into property_row
    from public.properties
    where id = payment_row.property_id;
    return jsonb_build_object(
      'fulfilled', true,
      'payment_id', payment_row.id,
      'property_id', payment_row.property_id,
      'property_title', property_row.title,
      'availability_status', property_row.availability_status,
      'status', payment_row.status
    );
  end if;

  if payment_row.status <> 'pending'
     or payment_row.expires_at <= now()
     or payment_row.amount_kobo <> p_amount_kobo
     or upper(coalesce(p_currency, '')) <> payment_row.currency then
    update public.property_payments
    set status = 'refund_pending',
        paystack_transaction_id = p_transaction_id,
        updated_at = now()
    where id = payment_row.id;
    return jsonb_build_object(
      'fulfilled', false,
      'refund_required', true,
      'payment_id', payment_row.id,
      'property_id', payment_row.property_id,
      'tenant_id', payment_row.tenant_id,
      'amount_kobo', payment_row.amount_kobo,
      'status', 'refund_pending'
    );
  end if;

  select * into property_row
  from public.properties
  where id = payment_row.property_id
  for update;
  if not found or property_row.availability_status <> 'available' then
    update public.property_payments
    set status = 'refund_pending',
        paystack_transaction_id = p_transaction_id,
        updated_at = now()
    where id = payment_row.id;
    return jsonb_build_object(
      'fulfilled', false,
      'refund_required', true,
      'payment_id', payment_row.id,
      'property_id', payment_row.property_id,
      'tenant_id', payment_row.tenant_id,
      'amount_kobo', payment_row.amount_kobo,
      'status', 'refund_pending'
    );
  end if;

  target_availability := case payment_row.purpose
    when 'rent' then 'rented'
    else 'sold'
  end;
  update public.properties
  set availability_status = target_availability,
      listing_status = target_availability,
      updated_at = now()
  where id = property_row.id;

  update public.property_payments
  set status = 'paid',
      paystack_transaction_id = p_transaction_id,
      paid_at = now(),
      updated_at = now()
  where id = payment_row.id
  returning * into payment_row;

  insert into public.notifications (user_id, title, message, type, link)
  values
    (payment_row.tenant_id, 'Payment confirmed',
      'Your payment was verified. The property is no longer available to other tenants.',
      'success', 'tenant-payments.html'),
    (payment_row.owner_id, 'Property payment confirmed',
      'A tenant completed payment. This property has been removed from public listings.',
      'success', 'owner-dashboard.html');

  return jsonb_build_object(
    'fulfilled', true,
    'payment_id', payment_row.id,
    'property_id', payment_row.property_id,
    'property_title', property_row.title,
    'availability_status', target_availability,
    'status', payment_row.status
  );
end;
$$;

create or replace function public.update_owner_status_and_notify(
  p_entity text,
  p_record_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  viewing_row public.viewings%rowtype;
  application_row public.applications%rowtype;
  previous_status text;
  target_tenant_id uuid;
  notification_title text;
  notification_message text;
  notification_type text := 'info';
  notification_link text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_entity = 'viewing' then
    if p_status not in ('accepted', 'declined', 'completed') then
      raise exception 'Unsupported viewing status';
    end if;

    select * into viewing_row
    from public.viewings
    where id = p_record_id and owner_id = auth.uid()
    for update;
    if not found then
      raise exception 'Viewing not found or not owned by the current user';
    end if;

    previous_status := viewing_row.status;
    if previous_status <> p_status then
      update public.viewings
      set status = p_status, updated_at = now()
      where id = p_record_id
      returning * into viewing_row;

      target_tenant_id := viewing_row.tenant_id;
      notification_link := 'viewing-requests.html';
      if p_status = 'accepted' then
        notification_title := 'Viewing request accepted';
        notification_message := 'The owner accepted your viewing request.';
        notification_type := 'success';
      elsif p_status = 'declined' then
        notification_title := 'Viewing request declined';
        notification_message := 'The owner is unable to arrange this viewing.';
        notification_type := 'warning';
      else
        notification_title := 'Viewing completed';
        notification_message := 'Your property viewing has been marked complete.';
      end if;
    end if;
  elsif p_entity = 'application' then
    if p_status not in ('under_review', 'accepted', 'rejected') then
      raise exception 'Unsupported application status';
    end if;

    select * into application_row
    from public.applications
    where id = p_record_id and owner_id = auth.uid()
    for update;
    if not found then
      raise exception 'Application not found or not owned by the current user';
    end if;

    previous_status := application_row.status;
    if previous_status <> p_status then
      update public.applications
      set status = p_status, updated_at = now()
      where id = p_record_id
      returning * into application_row;

      target_tenant_id := application_row.tenant_id;
      notification_link := 'tenant-dashboard.html';
      if p_status = 'under_review' then
        notification_title := 'Application under review';
        notification_message := 'The owner is reviewing your rental application.';
      elsif p_status = 'accepted' then
        notification_title := 'Application accepted';
        notification_message := 'The owner accepted your rental application.';
        notification_type := 'success';
      else
        notification_title := 'Application update';
        notification_message := 'The owner is unable to proceed with your rental application.';
        notification_type := 'warning';
      end if;
    end if;
  else
    raise exception 'Unsupported notification entity';
  end if;

  if previous_status <> p_status then
    insert into public.notifications (user_id, title, message, type, link)
    values (target_tenant_id, notification_title, notification_message, notification_type, notification_link);
  end if;

  if p_entity = 'viewing' then
    return to_jsonb(viewing_row);
  end if;
  return to_jsonb(application_row);
end;
$$;

revoke all on function public.create_property_payment_intent(uuid, text, text, bigint, text, timestamptz) from public, anon, authenticated;
revoke all on function public.fulfill_property_payment(text, bigint, text, bigint) from public, anon, authenticated;
revoke all on function public.update_owner_status_and_notify(text, uuid, text) from public, anon;
grant execute on function public.create_property_payment_intent(uuid, text, text, bigint, text, timestamptz) to service_role;
grant execute on function public.fulfill_property_payment(text, bigint, text, bigint) to service_role;
grant execute on function public.update_owner_status_and_notify(text, uuid, text) to authenticated;

notify pgrst, 'reload schema';

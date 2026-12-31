-- ============================================================
-- CITY OF PIEDMONT - Permanent Record: test network -> Base mainnet
-- Safe to re-run. Adds only; no existing column or row is dropped.
--
--   anchor_network    where the filing in anchor_tx lives:
--                     'arbitrumSepolia' (test, Aug-Dec 2026) or 'base'
--   anchor_publisher  the city's publisher address on Fangorn
--   anchor_prior      the test-network filing, kept once a record has
--                     been filed on Base
--
-- Then an hourly job that asks the website to file whatever is waiting.
-- It sends nothing when every record is already on Base.
-- ============================================================

do $$
declare t text;
begin
  foreach t in array array['minutes', 'public_notices', 'news'] loop
    execute format('alter table public.%I add column if not exists anchor_network text', t);
    execute format('alter table public.%I add column if not exists anchor_publisher text', t);
    execute format('alter table public.%I add column if not exists anchor_prior jsonb', t);
    execute format('update public.%I set anchor_network = ''arbitrumSepolia'' where anchor_tx is not null and anchor_network is null', t);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'file_records_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'file_records_cron', 'Hourly call to /api/cron/file-records');
  end if;
end $$;

create or replace function public.file_records_secret()
returns text language sql stable security definer set search_path = ''
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'file_records_cron' $$;
revoke all on function public.file_records_secret() from public, anon, authenticated;
grant execute on function public.file_records_secret() to service_role;

create or replace function public.file_records_call()
returns bigint language plpgsql security definer set search_path = ''
as $$
declare request_id bigint;
begin
  if not exists (
    select 1 from public.minutes where anchor_status <> 'skipped' and (anchor_status <> 'anchored' or anchor_network is distinct from 'base')
    union all
    select 1 from public.public_notices where anchor_status <> 'skipped' and (anchor_status <> 'anchored' or anchor_network is distinct from 'base')
    union all
    select 1 from public.news where anchor_status <> 'skipped' and (anchor_status <> 'anchored' or anchor_network is distinct from 'base')
  ) then return null; end if;

  select net.http_post(
    url := 'https://www.piedmontcity.org/api/cron/file-records',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.file_records_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into request_id;
  return request_id;
end $$;
revoke all on function public.file_records_call() from public, anon, authenticated;
grant execute on function public.file_records_call() to service_role;

select cron.schedule('file-records', '23 * * * *', 'select public.file_records_call()');

create or replace function public.prevent_genie_wallet_ledger_mutation()
returns trigger language plpgsql as $$
begin
 raise exception 'Genie wallet ledger entries are immutable; write a compensating adjustment instead.';
end;
$$;
revoke all on function public.prevent_genie_wallet_ledger_mutation() from public, anon, authenticated;
drop trigger if exists genie_wallet_ledger_immutable on public.genie_wallet_ledger;
create trigger genie_wallet_ledger_immutable before update or delete on public.genie_wallet_ledger
for each row execute function public.prevent_genie_wallet_ledger_mutation();

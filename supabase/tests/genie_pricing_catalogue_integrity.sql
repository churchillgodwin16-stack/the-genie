-- Safe, read-only catalogue integrity checks. No data is changed.
begin;
do $$
declare
  v_today date := current_date;
  v_pair record;
  v_count integer;
begin
  for v_pair in
    select * from (values
      ('gpt-6.1-terra','text','input_usd_per_million,cached_input_usd_per_million,output_usd_per_million'),
      ('gpt-image-2.6-sunburst','image','input_usd_per_million,cached_input_usd_per_million,output_usd_per_million'),
      ('gpt-image-2.6-sunburst','text','input_usd_per_million,cached_input_usd_per_million'),
      ('web_search_tool','call','per_call_usd'),
      ('gpt-realtime-2.1-mini','audio','input_usd_per_million,cached_input_usd_per_million,output_usd_per_million'),
      ('gpt-realtime-2.1-mini','image','input_usd_per_million,cached_input_usd_per_million'),
      ('gpt-realtime-2.1-mini','text','input_usd_per_million,cached_input_usd_per_million,output_usd_per_million'),
      ('gpt-4o-mini-transcribe','audio','input_usd_per_million,output_usd_per_million,per_minute_usd'),
      ('gpt-live-transcribe','audio','per_minute_usd')
    ) as required(model,modality,required_fields)
  loop
    select count(*) into v_count
    from public.genie_ai_model_pricing p
    where p.model=v_pair.model and p.modality=v_pair.modality
      and p.effective_from<=v_today
      and (p.effective_to is null or p.effective_to>=v_today);
    if v_count<>1 then
      raise exception 'Expected exactly one current pricing row for % / %, found %',
        v_pair.model,v_pair.modality,v_count;
    end if;
  end loop;

  if exists (
    select 1 from public.genie_ai_model_pricing
    where (input_usd_per_million is not null and input_usd_per_million<0)
       or (cached_input_usd_per_million is not null and cached_input_usd_per_million<0)
       or (output_usd_per_million is not null and output_usd_per_million<0)
       or (per_call_usd is not null and per_call_usd<0)
       or (per_minute_usd is not null and per_minute_usd<0)
  ) then
    raise exception 'Pricing catalogue contains a negative price.';
  end if;

  if exists (
    select 1 from public.genie_billing_plans
    where is_active=true
  ) then
    raise exception 'A billing plan is active before launch approval.';
  end if;

  if (select wallet_enforcement_enabled from public.genie_billing_controls where singleton_id=1) is distinct from false then
    raise exception 'Wallet enforcement is not safely OFF.';
  end if;
end $$;
rollback;

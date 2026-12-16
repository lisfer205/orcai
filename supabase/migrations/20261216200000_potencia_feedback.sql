-- =============================================================================
-- Orçaí — potência nas contas (5^2, 5²) e feedbacks (problema ou ideia)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Contas digitadas: agora com ^. A ordem é a do Excel.
-- -----------------------------------------------------------------------------
create or replace function calcular(p_texto text) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  s text := regexp_replace(coalesce(p_texto, ''), '\s', '', 'g');
  t text;
  conta text := '';
  r numeric;
begin
  s := regexp_replace(s, '^=', '');
  s := regexp_replace(s, '[x×]', '*', 'gi');
  s := replace(replace(s, '²', '^2'), '³', '^3');
  if s = '' then return null; end if;
  if length(s) > 300 or s !~ '^[0-9.,+*/()^-]+$' then
    raise exception 'Conta inválida: "%". Use só números e + - * / ^ ( ).', p_texto;
  end if;
  if s ~ '--|/\*|\*/|\*\*|//' then
    raise exception 'Conta inválida: "%".', p_texto;
  end if;
  -- expoente simples: evita número gigante travando o banco
  if s ~ '\^(?!\d{1,2}([.,]\d{1,2})?(?![\d.,]))' then
    raise exception 'Conta inválida: "%". Depois do ^ use um número simples, como 5^2.', p_texto;
  end if;
  for t in select m[1] from regexp_matches(s, '([0-9.,]+|[^0-9.,])', 'g') m loop
    if t ~ '[0-9.,]' then
      if t ~ '^\d{1,3}(\.\d{3})+,\d+$' then t := replace(replace(t, '.', ''), ',', '.');
      elsif t ~ '^\d*,\d+$' then t := '0' || replace(t, ',', '.');
      elsif t ~ '^\d{1,3}(\.\d{3})+$' then
        -- "1.234" pode ser mil duzentos e trinta e quatro ou 1,234: não adivinha
        raise exception 'Número ambíguo: "%". Escreva % ou %.', t, replace(t, '.', ''), regexp_replace(t, '\.(\d+)$', ',\1');
      elsif t !~ '^\d+(\.\d+)?$' then
        raise exception 'Número inválido: "%".', t;
      end if;
      t := t || '::numeric';
    end if;
    conta := conta || t;
  end loop;
  begin
    execute 'select (' || conta || ')::numeric' into r;
  exception
    when division_by_zero then raise exception 'Divisão por zero em "%".', p_texto;
    when others then raise exception 'Conta inválida: "%".', p_texto;
  end;
  if abs(r) > 1e12 then raise exception 'Resultado grande demais: "%".', p_texto; end if;
  return round(r, 10);
end $$;

-- -----------------------------------------------------------------------------
-- Feedbacks: todos enviam e veem os próprios; quem tem a permissão vê e responde todos
-- -----------------------------------------------------------------------------
insert into permissoes (ordem, grupo, chave, rotulo, ajuda) values
  (80, 'Configurações', 'feedbacks', 'Ver e responder todos os feedbacks', 'Qualquer pessoa pode enviar e acompanhar os próprios.');

create table feedbacks (
  id             bigserial primary key,
  usuario_id     uuid not null default auth.uid() references usuarios on delete cascade,
  tipo           text not null check (tipo in ('problema', 'ideia')),
  texto          text not null check (length(trim(texto)) between 1 and 4000),
  tela           text,
  versao         text,
  dispositivo    text,
  anexo          text,              -- caminho no bucket "feedback": <usuario>/<arquivo>
  status         text not null default 'novo' check (status in ('novo', 'em_analise', 'feito', 'nao_vai_ser_feito')),
  resposta       text,
  respondido_por uuid references usuarios on delete set null,
  respondido_em  timestamptz,
  criado_em      timestamptz not null default now()
);
create index on feedbacks (status, criado_em desc);

-- quem responde muda só situação e resposta; só o Gestor edita o que foi escrito
create function preparar_feedback() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.usuario_id := auth.uid();
    new.status := 'novo';
    new.resposta := null; new.respondido_por := null; new.respondido_em := null;
    new.criado_em := now();
  elsif auth.uid() is not null then
    new.usuario_id := old.usuario_id; new.tela := old.tela; new.versao := old.versao;
    new.dispositivo := old.dispositivo; new.anexo := old.anexo; new.criado_em := old.criado_em;
    if not tem('permissoes') then
      new.tipo := old.tipo; new.texto := old.texto;
    end if;
    if new.status is distinct from old.status or new.resposta is distinct from old.resposta then
      new.respondido_por := auth.uid();
      new.respondido_em := now();
    end if;
  end if;
  return new;
end $$;
create trigger preparar before insert or update on feedbacks for each row execute function preparar_feedback();

alter table feedbacks enable row level security;
create policy ler       on feedbacks for select to authenticated using (usuario_id = (select auth.uid()) or (select tem('feedbacks')));
create policy enviar    on feedbacks for insert to authenticated with check ((select eh_usuario()));
create policy responder on feedbacks for update to authenticated using ((select tem('feedbacks'))) with check ((select tem('feedbacks')));
create policy excluir   on feedbacks for delete to authenticated using ((select tem('permissoes')));

revoke all on feedbacks from anon;
revoke all on sequence feedbacks_id_seq from anon;
revoke execute on function preparar_feedback() from public, anon;
grant select, insert, update, delete on feedbacks to authenticated;
grant usage, select on sequence feedbacks_id_seq to authenticated;

-- print ou foto: pasta = id de quem enviou
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;   -- banco de teste, sem Storage
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('feedback', 'feedback', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
  execute $p$
    create policy "feedback: enviar na própria pasta" on storage.objects for insert to authenticated
    with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = auth.uid()::text and public.eh_usuario())
  $p$;
  execute $p$
    create policy "feedback: ver o próprio ou quem responde" on storage.objects for select to authenticated
    using (bucket_id = 'feedback' and ((storage.foldername(name))[1] = auth.uid()::text or public.tem('feedbacks')))
  $p$;
  execute $p$
    create policy "feedback: gestor exclui anexo" on storage.objects for delete to authenticated
    using (bucket_id = 'feedback' and public.tem('permissoes'))
  $p$;
end $$;

-- =============================================================================
-- Orçaí — usuários, perfis, permissões e histórico
--
-- A segurança fica no banco (RLS): o código do site é público (GitHub Pages).
-- Modelo do Atarefando: perfil (conjunto de permissões) + exceções por pessoa.
-- =============================================================================

create table permissoes (
  chave  text primary key,
  grupo  text not null,
  rotulo text not null,
  ajuda  text,
  ordem  int  not null
);

insert into permissoes (ordem, grupo, chave, rotulo, ajuda) values
  (10, 'Obras',         'todas_obras',         'Ver todas as obras', 'Sem esta, só as obras ligadas à pessoa (tela Usuários).'),
  (11, 'Obras',         'cad_obras',           'Criar, editar e excluir obras', null),
  (20, 'Orçamento',     'editar_dados',        'Dados da obra', 'Parâmetros, torres, tipos de apto e mês do INCC.'),
  (21, 'Orçamento',     'editar_levantamento', 'Editar o levantamento', 'Nas apropriações em que a pessoa é responsável e nas que estão sem responsável.'),
  (22, 'Orçamento',     'editar_todas',        'Editar o levantamento de qualquer apropriação', null),
  (23, 'Orçamento',     'estrutura',           'Incluir, retirar e distribuir apropriações', 'Define o responsável de cada uma.'),
  (30, 'Base',          'cad_base',            'Base de preços: insumos e INCC', 'Vale para todas as obras em edição.'),
  (31, 'Base',          'cad_padrao',          'Lista padrão de apropriações', null),
  (90, 'Configurações', 'usuarios',            'Usuários, senhas e obras de cada um', 'Não altera gestores nem muda perfis.'),
  (91, 'Configurações', 'permissoes',          'Perfis e permissões', 'Exclusiva do perfil Gestor.');

-- -----------------------------------------------------------------------------
-- Perfis
-- -----------------------------------------------------------------------------
create table perfis (
  id         smallserial primary key,
  nome       text not null unique check (length(trim(nome)) > 0),
  tudo       boolean not null default false,       -- perfil Gestor: tem tudo, sempre
  permissoes text[] not null default '{}',
  constraint so_gestor_gerencia_permissoes check (tudo or not ('permissoes' = any (permissoes)))
);
create unique index um_perfil_gestor on perfis (tudo) where tudo;

insert into perfis (nome, tudo, permissoes) values
  ('Gestor', true, '{}'),
  ('Orçamentista', false, array['editar_dados', 'editar_levantamento']),
  ('Visualizador', false, '{}');

create function limpar_permissoes_perfil() returns trigger
language plpgsql set search_path = public as $$
begin
  new.permissoes := array(select p.chave from permissoes p where p.chave = any (new.permissoes) order by p.ordem);
  new.nome := trim(new.nome);
  return new;
end $$;
create trigger limpar before insert or update on perfis for each row execute function limpar_permissoes_perfil();

create table usuarios (
  id        uuid primary key references auth.users on delete cascade,
  nome      text not null check (length(trim(nome)) > 0),
  login     text not null unique,
  perfil_id smallint not null references perfis,
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);

-- exceções por pessoa
create table usuario_permissoes (
  usuario_id uuid not null references usuarios on delete cascade,
  permissao  text not null references permissoes on delete cascade,
  efeito     text not null check (efeito in ('dar', 'retirar')),
  primary key (usuario_id, permissao),
  constraint nao_dar_gerenciar check (not (permissao = 'permissoes' and efeito = 'dar'))
);

-- -----------------------------------------------------------------------------
-- Histórico: quem mudou o quê. Importações (sem login) não entram.
-- -----------------------------------------------------------------------------
create table historico (
  id          bigserial primary key,
  tabela      text not null,
  registro_id text not null,
  acao        text not null,
  antes       jsonb,
  depois      jsonb,
  usuario     uuid default auth.uid(),
  em          timestamptz not null default now()
);
create index on historico (tabela, registro_id);

create function registrar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_linha jsonb := to_jsonb(coalesce(new, old));
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then return new; end if;
  insert into historico (tabela, registro_id, acao, antes, depois)
  values (
    tg_table_name,
    coalesce(v_linha ->> 'id', concat_ws(':', v_linha ->> 'usuario_id', v_linha ->> 'revisao_id', v_linha ->> 'obra_id',
                                              v_linha ->> 'insumo_id', v_linha ->> 'permissao', v_linha ->> 'mes')),
    lower(tg_op),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger hist after insert or update or delete on perfis             for each row execute function registrar_historico();
create trigger hist after insert or update or delete on usuarios           for each row execute function registrar_historico();
create trigger hist after insert or update or delete on usuario_permissoes for each row execute function registrar_historico();

-- -----------------------------------------------------------------------------
-- Permissões efetivas: as do perfil (Gestor = todas) + "dar" − "retirar".
-- -----------------------------------------------------------------------------
create function permissoes_de(p_usuario uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_tudo  boolean;
  v_perms text[];
begin
  select p.tudo, case when p.tudo then (select array_agg(chave) from permissoes) else p.permissoes end
    into v_tudo, v_perms
  from usuarios u join perfis p on p.id = u.perfil_id
  where u.id = p_usuario and u.ativo;
  if not found then
    return '{}';
  end if;
  return array(
    select c from (
      select unnest(v_perms) as c
      union
      select permissao from usuario_permissoes where usuario_id = p_usuario and efeito = 'dar'
      except
      select permissao from usuario_permissoes
       where usuario_id = p_usuario and efeito = 'retirar'
         and not (v_tudo and permissao in ('permissoes', 'usuarios'))
    ) x
    where c <> 'permissoes' or v_tudo
    order by c);
end $$;

create function minhas_permissoes() returns text[]
language sql stable security definer set search_path = public as $$
  select permissoes_de(auth.uid())
$$;

create function tem(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select p = any (permissoes_de(auth.uid()))
$$;

-- usuário liberado pelo gestor (conta criada no Auth, mas sem linha em usuarios, não vê nada)
create function eh_usuario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios where id = auth.uid() and ativo)
$$;

-- -----------------------------------------------------------------------------
-- Proteção dos usuários: ninguém sobe o próprio poder
-- -----------------------------------------------------------------------------
create function proteger_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_era_gestor boolean := false;
  v_vira_gestor boolean := false;
begin
  -- sem login (migrações, SQL do painel): sem restrição
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    select tudo into v_era_gestor from perfis where id = old.perfil_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select tudo into v_vira_gestor from perfis where id = new.perfil_id;
  end if;

  if not tem('permissoes') then
    if v_era_gestor or v_vira_gestor then
      raise exception 'Só um gestor cria ou altera outro gestor.';
    end if;
    if tg_op = 'UPDATE' and new.perfil_id <> old.perfil_id then
      raise exception 'Só quem gerencia permissões muda o perfil de alguém.';
    end if;
    if tg_op = 'INSERT' and exists (
         select unnest(permissoes) from perfis where id = new.perfil_id
         except select unnest(minhas_permissoes())) then
      raise exception 'Você não pode criar alguém com mais permissões do que você.';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.id = auth.uid() and v_era_gestor and (not new.ativo or not v_vira_gestor) then
    raise exception 'Você não pode tirar o seu próprio acesso de gestor.';
  end if;
  if tg_op = 'DELETE' and old.id = auth.uid() then
    raise exception 'Você não pode excluir o seu próprio usuário.';
  end if;
  return coalesce(new, old);
end $$;
create trigger proteger before insert or update or delete on usuarios
  for each row execute function proteger_usuario();

-- O login é um e-mail interno <login>@orcai.app no Auth do Supabase.
create function gestor_alterar_acesso(p_usuario uuid, p_login text default null, p_senha text default null)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_login text := lower(trim(p_login));
  v_email text;
begin
  if not tem('usuarios') then
    raise exception 'Sem permissão para alterar o acesso de outros usuários.';
  end if;
  if not exists (select 1 from usuarios where id = p_usuario) then
    raise exception 'Usuário não encontrado.';
  end if;
  if not tem('permissoes') and exists (
       select 1 from usuarios u join perfis p on p.id = u.perfil_id where u.id = p_usuario and p.tudo) then
    raise exception 'Só um gestor altera o acesso de outro gestor.';
  end if;

  if v_login is not null and v_login <> '' then
    if v_login !~ '^[a-z0-9._-]{3,}$' then
      raise exception 'Usuário: só letras minúsculas, números, ponto ou traço (mínimo 3).';
    end if;
    if exists (select 1 from usuarios where login = v_login and id <> p_usuario) then
      raise exception 'Já existe um usuário "%".', v_login;
    end if;
    v_email := v_login || '@orcai.app';
    update usuarios set login = v_login where id = p_usuario;
    update auth.users set email = v_email, updated_at = now() where id = p_usuario;
    update auth.identities
       set identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = now()
     where user_id = p_usuario and provider = 'email';
  end if;

  if p_senha is not null and p_senha <> '' then
    if length(p_senha) < 6 then
      raise exception 'A senha precisa ter pelo menos 6 caracteres.';
    end if;
    update auth.users
       set encrypted_password = crypt(p_senha, gen_salt('bf')), updated_at = now()
     where id = p_usuario;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Acesso às linhas
-- -----------------------------------------------------------------------------
alter table permissoes         enable row level security;
alter table perfis             enable row level security;
alter table usuarios           enable row level security;
alter table usuario_permissoes enable row level security;
alter table historico          enable row level security;

create policy ler      on permissoes for select to authenticated using ((select eh_usuario()));
create policy ler      on perfis     for select to authenticated using ((select eh_usuario()));
create policy criar    on perfis     for insert to authenticated with check ((select tem('permissoes')) and not tudo);
create policy editar   on perfis     for update to authenticated using ((select tem('permissoes'))) with check ((select tem('permissoes')));
create policy excluir  on perfis     for delete to authenticated using ((select tem('permissoes')) and not tudo);
create policy ler      on usuarios   for select to authenticated using (id = auth.uid() or (select eh_usuario()));
create policy escrever on usuarios   for all    to authenticated using ((select tem('usuarios'))) with check ((select tem('usuarios')));
create policy ler      on usuario_permissoes for select to authenticated using (usuario_id = auth.uid() or (select tem('permissoes')));
create policy escrever on usuario_permissoes for all    to authenticated using ((select tem('permissoes'))) with check ((select tem('permissoes')));
create policy ler      on historico  for select to authenticated using ((select tem('permissoes')));

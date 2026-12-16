-- =============================================================================
-- Orçaí — etapa 1: base de preços, obras, dados da obra e levantamento
--
-- O cálculo existe em um lugar só: a visão itens_calc.
--   quantidade total = qtd × multiplicador × (1 + perda), com UN arredondada
--   preço            = preço da base ÷ INCC do mês do preço × INCC travado na revisão
--   material         = quantidade total × preço
-- O que falta nunca vira R$ 0,00 calado: vira pendência (visão pendencias).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Contas digitadas: "8*2+3", "=12,5*4", "1.234,56". Só números e + - * / ( ).
-- -----------------------------------------------------------------------------
create function calcular(p_texto text) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  s text := regexp_replace(coalesce(p_texto, ''), '\s', '', 'g');
  t text;
  conta text := '';
  r numeric;
begin
  s := regexp_replace(s, '^=', '');
  s := regexp_replace(s, '[x×]', '*', 'gi');
  if s = '' then return null; end if;
  if length(s) > 300 or s !~ '^[0-9.,+*/()-]+$' then
    raise exception 'Conta inválida: "%". Use só números e + - * / ( ).', p_texto;
  end if;
  if s ~ '--|/\*|\*/|\*\*|//' then
    raise exception 'Conta inválida: "%".', p_texto;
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
  return round(r, 10);
end $$;

-- sem acento e em maiúsculas, para comparar nomes
create function normalizar(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(trim(translate(upper(p), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'AAAAAEEEEIIIIOOOOOUUUUC')), '\s+', ' ', 'g')
$$;

-- -----------------------------------------------------------------------------
-- Base única (vale para todas as obras)
-- -----------------------------------------------------------------------------
create table incc (
  mes    date primary key check (extract(day from mes) = 1),
  indice numeric not null check (indice > 0)
);

create table disciplinas (
  id     smallserial primary key,
  numero smallint not null unique,
  sigla  text not null unique,
  nome   text not null
);

create table insumos (
  id         serial primary key,
  codigo     text not null unique check (length(trim(codigo)) > 0),
  nome       text not null check (length(trim(nome)) > 0),
  unidade    text not null check (unidade = upper(trim(unidade)) and unidade <> ''),
  preco      numeric check (preco >= 0),                -- vazio = sem preço (vira pendência)
  mes_preco  date references incc,                      -- mês do INCC em que o preço foi cotado
  perda      numeric not null default 0 check (perda >= 0 and perda < 1),
  material   text,
  obs        text,
  ativo      boolean not null default true,
  alterado_em  timestamptz not null default now(),
  alterado_por uuid references usuarios on delete set null,
  constraint preco_precisa_de_mes check (preco is null or mes_preco is not null)
);
create unique index insumo_nome_unico on insumos (normalizar(nome));

create function preparar_insumo() returns trigger
language plpgsql set search_path = public as $$
begin
  new.codigo  := upper(trim(new.codigo));
  new.nome    := regexp_replace(trim(new.nome), '\s+', ' ', 'g');
  new.unidade := upper(trim(new.unidade));
  new.alterado_em := now();
  new.alterado_por := auth.uid();
  return new;
end $$;
create trigger preparar before insert or update on insumos for each row execute function preparar_insumo();

-- Lista padrão de apropriações (a do Now 111): toda obra nova nasce com ela
create table apropriacoes_padrao (
  id            serial primary key,
  disciplina_id smallint not null references disciplinas,
  numero        text not null unique check (numero ~ '^\d+\.\d+$'),
  nome          text not null check (length(trim(nome)) > 0),
  codigo_sienge text,
  indicador     text,          -- nome do parâmetro que dá a quantidade orçada
  grupo         text,          -- grupo no resumo
  ativo         boolean not null default true
);

-- Parâmetros com que toda obra nova nasce
create table parametros_padrao (
  id      serial primary key,
  nome    text not null unique,
  grupo   text not null,
  unidade text,
  chave   text unique,
  automatico boolean not null default false     -- somado dos tipos de apto e das torres
);

insert into parametros_padrao (grupo, nome, unidade, chave, automatico) values
  ('Unidades',    'APARTAMENTO',                 'UN', 'aptos',             true),
  ('Unidades',    'BANHEIRO',                    'UN', 'banheiros',         true),
  ('Unidades',    'KIT ESGOTO',                  'UN', 'kits_esgoto',       true),
  ('Unidades',    'KIT PEX',                     'UN', 'kits_pex',          true),
  ('Torres',      'QTDE DE TORRE',               'UN', 'torres',            true),
  ('Torres',      'PAVIMENTO',                   'UN', 'pavimentos',        true),
  ('Torres',      'PRUMADA DE INCÊNDIO',         'UN', 'prumadas_incendio', true),
  ('Torres',      'PRUMADA DE GÁS',              'UN', 'prumadas_gas',      true),
  ('Torres',      'PRUMADA DE ÁGUA',             'UN', 'prumadas_agua',     true),
  ('Torres',      'PRUMADA MEIO PAVIMENTO',      'UN', null,                false),
  ('Torres',      'COBERTURA',                   'UN', null,                false),
  ('Torres',      'SHAFT DE PRUMADA',            'UN', null,                false),
  ('Torres',      'SHAFT NO APTO (BANHO E COZINHA)', 'UN', null,            false),
  ('Áreas',       'ÁREA TOTAL CONSTRUÍDA',       'M²', 'area_construida',   false),
  ('Áreas',       'ÁREA TOTAL DE LAJE',          'M²', 'area_aptos',        true),
  ('Áreas',       'ÁREA DO TÉRREO',              'M²', 'area_terreo',       true),
  ('Áreas',       'ÁREA TOTAL DE ÁTICO',         'M²', null,                false),
  ('Áreas',       'ÁREA TOTAL DE GARAGEM',       'M²', null,                false),
  ('Áreas',       'ÁREA TOTAL DE LAJES DO LAZER', 'M²', null,               false),
  ('Áreas',       'ÁREA TOTAL DE LAJE DAS EDIFICAÇÕES COMPLEMENTARES', 'M²', null, false),
  ('Áreas',       'ÁREA COMUM (LAZER + COMPLEMENTARES)', 'M²', null,       false),
  ('Prazo',       'TEMPO DE OBRA',               'MÊS', 'tempo_obra',       false),
  ('Prazo',       '1/4 DO TEMPO DE OBRA',        'MÊS', null,               false),
  ('Prazo',       'VERBA',                       'UN', null,                false),
  ('Elétrica',    'PONTO ELÉTRICO EM ALVENARIA E DRY WALL', 'UN', null,    false),
  ('Elétrica',    'SALA DE QUADROS',             'UN', null,                false),
  ('Elétrica',    'PONTO DE SISTEMAS NA COBERTURA', 'UN', null,            false),
  ('Elétrica',    'POTÊNCIA DO GERADOR (KVA)',   'KVA', null,               false),
  ('Elétrica',    'QTDE DE SENSOR ATIVO',        'UN', null,                false),
  ('Elétrica',    'QTDE DE CÂMERAS ENTREGUES',   'UN', null,                false),
  ('Hidráulica',  'BARRILETE',                   'UN', null,                false),
  ('Hidráulica',  'CAIXA DE GORDURA E SABÃO',    'UN', null,                false),
  ('Hidráulica',  'CAIXA DE INFILTRAÇÃO',        'UN', null,                false),
  ('Hidráulica',  'POÇO DE INFILTRAÇÃO',         'UN', null,                false),
  ('Hidráulica',  'CAVALETE EXTERNO',            'UN', null,                false),
  ('Hidráulica',  'CASA DE GÁS',                 'UN', null,                false),
  ('Hidráulica',  'HIDRANTE NO PAVIMENTO',       'UN', null,                false),
  ('Hidráulica',  'RESERVATÓRIO INFERIOR',       'UN', null,                false),
  ('Hidráulica',  'VOLUME DO RESERVATÓRIO SUPERIOR', 'L', null,             false),
  ('Hidráulica',  'VOLUME DO RESERVATÓRIO INFERIOR', 'L', null,             false),
  ('Hidráulica',  'VOLUME TOTAL DOS RESERVATÓRIOS', 'L', null,              false),
  ('Equipamentos', 'QTDE DE BOMBAS',             'UN', null,                false),
  ('Equipamentos', 'BOMBA DA PISCINA',           'UN', null,                false),
  ('Equipamentos', 'QTDE DE EQUIPAMENTOS DE PISCINA', 'UN', null,          false),
  ('Equipamentos', 'QTDE DE TORRE DE AÇO',       'UN', null,                false),
  ('Equipamentos', 'VENTOKIT',                   'UN', null,                false),
  ('Equipamentos', 'PONTOS ENTREGUES DE AR CONDICIONADO', 'UN', null,      false);

-- -----------------------------------------------------------------------------
-- Obras e revisões
-- -----------------------------------------------------------------------------
create table obras (
  id        serial primary key,
  nome      text not null check (length(trim(nome)) > 0),
  cidade    text,
  ativa     boolean not null default true,
  criada_em timestamptz not null default now()
);
create unique index obra_nome_unico on obras (normalizar(nome));

create table usuario_obra (
  usuario_id uuid not null references usuarios on delete cascade,
  obra_id    int  not null references obras on delete cascade,
  primary key (usuario_id, obra_id)
);

create table revisoes (
  id             serial primary key,
  obra_id        int not null references obras on delete cascade,
  numero         smallint not null default 0 check (numero >= 0),
  situacao       text not null default 'edicao' check (situacao in ('edicao', 'fechada')),
  mes_incc       date not null references incc,          -- INCC travado: só muda se alguém mudar aqui
  arredondamento text not null default 'cima' check (arredondamento in ('cima', 'normal')),
  origem         text not null default 'sistema' check (origem in ('sistema', 'planilha')),
  criada_em      timestamptz not null default now(),
  fechada_em     timestamptz,
  unique (obra_id, numero)
);

-- Dados da obra ficam na revisão: a R01 pode mudar a quantidade de aptos sem mexer na R00
create table torres (
  id          serial primary key,
  revisao_id  int not null references revisoes on delete cascade,
  nome        text not null check (length(trim(nome)) > 0),
  aptos       int not null default 0 check (aptos >= 0),
  pavimentos  int not null default 0 check (pavimentos >= 0),
  prumadas_incendio int not null default 0 check (prumadas_incendio >= 0),
  prumadas_gas      int not null default 0 check (prumadas_gas >= 0),
  prumadas_agua     int not null default 0 check (prumadas_agua >= 0),
  area_terreo numeric not null default 0 check (area_terreo >= 0),
  unique (revisao_id, nome)
);

create table tipos_apto (
  id          serial primary key,
  revisao_id  int not null references revisoes on delete cascade,
  nome        text not null check (length(trim(nome)) > 0),
  qtde        int not null default 0 check (qtde >= 0),
  area        numeric not null default 0 check (area >= 0),
  banheiros   int not null default 0 check (banheiros >= 0),
  kits_esgoto int not null default 0 check (kits_esgoto >= 0),
  kits_pex    int not null default 0 check (kits_pex >= 0),
  unique (revisao_id, nome)
);

-- Parâmetros: são os multiplicadores do levantamento e as quantidades do orçamento
create table parametros (
  id           serial primary key,
  revisao_id   int not null references revisoes on delete cascade,
  nome         text not null check (length(trim(nome)) > 0),
  grupo        text not null default 'Outros',
  unidade      text,
  chave        text,
  automatico   boolean not null default false,
  tipo_apto_id int references tipos_apto on delete cascade,
  valor_texto  text,          -- o que foi digitado (aceita conta)
  valor        numeric,       -- resultado
  constraint automatico_tem_chave check (not automatico or chave is not null)
);
create unique index parametro_nome_unico  on parametros (revisao_id, normalizar(nome));
create unique index parametro_chave_unica on parametros (revisao_id, chave) where chave is not null and chave <> 'tipo';
create index on parametros (tipo_apto_id);

create function valor_automatico(p_revisao int, p_chave text, p_tipo int) returns numeric
language plpgsql stable set search_path = public as $$
begin
  if p_chave = 'tipo' then
    return (select qtde from tipos_apto where id = p_tipo);
  elsif p_chave in ('aptos', 'banheiros', 'kits_esgoto', 'kits_pex', 'area_aptos') then
    return (select coalesce(sum(qtde * case p_chave when 'aptos' then 1 when 'banheiros' then banheiros
                     when 'kits_esgoto' then kits_esgoto when 'kits_pex' then kits_pex else area end), 0)
              from tipos_apto where revisao_id = p_revisao);
  end if;
  return (select coalesce(sum(case p_chave when 'torres' then 1 when 'pavimentos' then pavimentos
                   when 'prumadas_incendio' then prumadas_incendio when 'prumadas_gas' then prumadas_gas
                   when 'prumadas_agua' then prumadas_agua when 'area_terreo' then area_terreo end), 0)
            from torres where revisao_id = p_revisao);
end $$;

create function preparar_parametro() returns trigger
language plpgsql set search_path = public as $$
begin
  new.nome := upper(regexp_replace(trim(new.nome), '\s+', ' ', 'g'));
  if tg_op = 'UPDATE' then new.revisao_id := old.revisao_id; end if;
  if new.automatico then
    new.valor_texto := null;
    new.valor := valor_automatico(new.revisao_id, new.chave, new.tipo_apto_id);
  else
    new.valor := calcular(new.valor_texto);
    if new.valor < 0 then raise exception 'O valor de % não pode ser negativo.', new.nome; end if;
  end if;
  return new;
end $$;
create trigger preparar before insert or update on parametros for each row execute function preparar_parametro();

-- mudou torre ou tipo de apto: recalcula os parâmetros somados
create function atualizar_automaticos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_revisao int := coalesce(new.revisao_id, old.revisao_id);
begin
  if tg_table_name = 'tipos_apto' then
    if tg_op = 'INSERT' then
      insert into parametros (revisao_id, nome, grupo, unidade, chave, automatico, tipo_apto_id)
      values (new.revisao_id, 'APTOS · ' || new.nome, 'Tipos de apto', 'UN', 'tipo', true, new.id);
    elsif tg_op = 'UPDATE' and new.nome <> old.nome then
      update parametros set nome = 'APTOS · ' || new.nome where tipo_apto_id = new.id;
    end if;
  end if;
  update parametros set automatico = true where revisao_id = v_revisao and automatico;
  return null;
end $$;
create trigger somar after insert or update or delete on tipos_apto for each row execute function atualizar_automaticos();
create trigger somar after insert or update or delete on torres     for each row execute function atualizar_automaticos();

-- -----------------------------------------------------------------------------
-- Levantamento: apropriação › subapropriação › item
-- -----------------------------------------------------------------------------
create table apropriacoes (
  id             serial primary key,
  revisao_id     int not null references revisoes on delete cascade,
  disciplina_id  smallint not null references disciplinas,
  padrao_id      int references apropriacoes_padrao on delete set null,
  numero         text not null check (numero ~ '^\d+\.\d+$'),
  nome           text not null check (length(trim(nome)) > 0),
  codigo_sienge  text,
  grupo          text,
  indicador_id   int references parametros on delete set null,
  responsavel_id uuid references usuarios on delete set null,
  situacao       text not null default 'a_fazer' check (situacao in ('a_fazer', 'fazendo', 'pronta', 'nao_se_aplica')),
  unique (revisao_id, numero)
);

create table subapropriacoes (
  id             serial primary key,
  revisao_id     int not null references revisoes on delete cascade,
  apropriacao_id int not null references apropriacoes on delete cascade,
  nome           text not null check (length(trim(nome)) > 0),
  ordem          double precision not null default 0,
  mult_param_id  int references parametros,      -- multiplicador ligado a um parâmetro da obra
  mult_texto     text,                           -- ou digitado
  mult           numeric,
  constraint um_multiplicador check (mult_param_id is null or mult_texto is null)
);
create index on subapropriacoes (apropriacao_id);
create index on subapropriacoes (revisao_id);

create table itens (
  id                bigserial primary key,
  revisao_id        int not null references revisoes on delete cascade,
  subapropriacao_id int not null references subapropriacoes on delete cascade,
  ordem             double precision not null default 0,
  tipo              text not null default 'insumo' check (tipo in ('insumo', 'verba')),
  classe            text not null default 'material' check (classe in ('material', 'servico')),
  insumo_id         int references insumos,
  -- verba (contrato, taxa, custo fechado) e item de planilha antiga sem código na base
  descricao         text,
  unidade           text,
  preco             numeric check (preco >= 0),
  -- quantidade como foi digitada (aceita conta) e o resultado
  qtd_texto         text,
  qtd               numeric,
  -- multiplicador próprio; vazio = usa o da subapropriação
  mult_param_id     int references parametros,
  mult_texto        text,
  mult              numeric,
  -- perda própria; vazia = usa a do insumo
  perda             numeric check (perda >= 0 and perda < 1),
  perda_motivo      text,
  obs               text,
  origem            text,          -- de onde veio na planilha importada (aba e linha)
  criado_em         timestamptz not null default now(),
  criado_por        uuid references usuarios on delete set null,
  alterado_em       timestamptz not null default now(),
  alterado_por      uuid references usuarios on delete set null,
  constraint um_multiplicador check (mult_param_id is null or mult_texto is null),
  constraint tem_descricao check (insumo_id is not null or length(trim(coalesce(descricao, ''))) > 0),
  constraint verba_sem_insumo check (tipo = 'insumo' or insumo_id is null)
);
create index on itens (subapropriacao_id);
create index on itens (revisao_id);
create index on itens (insumo_id);

-- Preço negociado só para uma obra (não muda a base)
create table precos_obra (
  revisao_id int not null references revisoes on delete cascade,
  insumo_id  int not null references insumos,
  preco      numeric not null check (preco > 0),
  mes_preco  date not null references incc,
  motivo     text not null check (length(trim(motivo)) > 0),
  primary key (revisao_id, insumo_id)
);

create function conferir_parametro(p_param int, p_revisao int) returns void
language plpgsql stable set search_path = public as $$
begin
  if p_param is not null and not exists (select 1 from parametros where id = p_param and revisao_id = p_revisao) then
    raise exception 'Este multiplicador é de outra obra ou revisão.';
  end if;
end $$;

create function preparar_apropriacao() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.revisao_id := old.revisao_id; end if;
  perform conferir_parametro(new.indicador_id, new.revisao_id);
  return new;
end $$;
create trigger preparar before insert or update on apropriacoes for each row execute function preparar_apropriacao();

create function preparar_sub() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.apropriacao_id := old.apropriacao_id; end if;
  new.revisao_id := (select revisao_id from apropriacoes where id = new.apropriacao_id);
  new.nome := upper(regexp_replace(trim(new.nome), '\s+', ' ', 'g'));
  new.mult_texto := nullif(trim(new.mult_texto), '');
  new.mult := calcular(new.mult_texto);
  if new.mult < 0 then raise exception 'O multiplicador não pode ser negativo.'; end if;
  perform conferir_parametro(new.mult_param_id, new.revisao_id);
  return new;
end $$;
create trigger preparar before insert or update on subapropriacoes for each row execute function preparar_sub();

create function preparar_item() returns trigger
language plpgsql set search_path = public as $$
declare
  v_origem text;
begin
  select r.id, r.origem into new.revisao_id, v_origem
    from subapropriacoes s join revisoes r on r.id = s.revisao_id where s.id = new.subapropriacao_id;
  if tg_op = 'UPDATE' and new.revisao_id <> old.revisao_id then
    raise exception 'O item não pode mudar de obra.';
  end if;
  new.qtd_texto  := nullif(trim(new.qtd_texto), '');
  new.qtd        := calcular(new.qtd_texto);
  new.mult_texto := nullif(trim(new.mult_texto), '');
  new.mult       := calcular(new.mult_texto);
  if new.mult < 0 then raise exception 'O multiplicador não pode ser negativo.'; end if;
  perform conferir_parametro(new.mult_param_id, new.revisao_id);

  if new.insumo_id is not null then
    new.unidade := null; new.preco := null;        -- vêm sempre da base
    if v_origem = 'sistema' then new.descricao := null; end if;
  else
    new.unidade := upper(trim(new.unidade));
    if v_origem = 'sistema' and new.tipo = 'insumo' then
      raise exception 'Escolha o insumo na base. Para contrato, taxa ou custo fechado, use Verba.';
    end if;
  end if;
  new.perda_motivo := nullif(trim(new.perda_motivo), '');
  if new.perda is null then
    new.perda_motivo := null;
  elsif new.insumo_id is not null and new.perda_motivo is null then
    if new.perda = (select perda from insumos where id = new.insumo_id) then
      new.perda := null;
    else
      raise exception 'Para usar uma perda diferente da base, escreva o motivo.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_por := auth.uid();
  else
    new.criado_em := old.criado_em; new.criado_por := old.criado_por;
  end if;
  new.alterado_em := now(); new.alterado_por := auth.uid();
  return new;
end $$;
create trigger preparar before insert or update on itens for each row execute function preparar_item();

create trigger hist after insert or update or delete on insumos             for each row execute function registrar_historico();
create trigger hist after insert or update or delete on incc                for each row execute function registrar_historico();
create trigger hist after insert or update or delete on apropriacoes_padrao for each row execute function registrar_historico();
create trigger hist after insert or update or delete on obras               for each row execute function registrar_historico();
create trigger hist after insert or update or delete on usuario_obra        for each row execute function registrar_historico();
create trigger hist after insert or update or delete on revisoes            for each row execute function registrar_historico();
create trigger hist after insert or update or delete on torres              for each row execute function registrar_historico();
create trigger hist after insert or update or delete on tipos_apto          for each row execute function registrar_historico();
create trigger hist after insert or update or delete on precos_obra         for each row execute function registrar_historico();
create trigger hist after update or delete           on parametros          for each row execute function registrar_historico();
create trigger hist after update or delete           on apropriacoes        for each row execute function registrar_historico();
create trigger hist after update or delete           on subapropriacoes     for each row execute function registrar_historico();
create trigger hist after update or delete           on itens               for each row execute function registrar_historico();

-- =============================================================================
-- O cálculo
-- =============================================================================
create view itens_calc with (security_invoker = true) as
select
  b.id, b.revisao_id, b.subapropriacao_id, b.apropriacao_id, b.ordem, b.tipo, b.classe, b.insumo_id,
  b.codigo, b.nome, b.unidade,
  b.qtd_texto, b.qtd,
  b.mult_proprio, b.mult_param_id, b.mult_texto, b.multiplicador,
  b.perda, b.perda_base, b.perda_motivo,
  t.qtd_total,
  b.preco_base, b.mes_preco, b.preco_da_obra, b.preco_motivo, b.preco_unit,
  coalesce(t.qtd_total * b.preco_unit, 0) as total,
  b.obs, b.alterado_em, b.alterado_por,
  array_remove(array[
    case when b.insumo_id is null and b.tipo = 'insumo' then 'sem_codigo' end,
    case when not b.insumo_ativo then 'insumo_inativo' end,
    case when b.qtd is null then 'sem_quantidade' when b.qtd = 0 then 'quantidade_zero' end,
    case when b.multiplicador is null then 'sem_multiplicador' when b.multiplicador = 0 then 'multiplicador_zero' end,
    case when coalesce(b.preco_unit, 0) = 0 then 'sem_preco' end
  ], null) as problemas
from (
  select i.id, i.revisao_id, i.subapropriacao_id, s.apropriacao_id, i.ordem, i.tipo, i.classe, i.insumo_id,
         ins.codigo,
         coalesce(ins.nome, i.descricao)      as nome,
         coalesce(ins.unidade, i.unidade)     as unidade,
         coalesce(ins.ativo, true)            as insumo_ativo,
         i.qtd_texto, i.qtd,
         (i.mult_param_id is not null or i.mult_texto is not null) as mult_proprio,
         i.mult_param_id, i.mult_texto,
         case when i.mult_param_id is not null then pi.valor
              when i.mult_texto is not null    then i.mult
              when s.mult_param_id is not null then ps.valor
              else s.mult end                 as multiplicador,
         coalesce(i.perda, ins.perda, 0)      as perda,
         ins.perda                            as perda_base,
         i.perda_motivo,
         case when i.insumo_id is null then i.preco else coalesce(po.preco, ins.preco) end as preco_base,
         case when i.insumo_id is not null then coalesce(po.mes_preco, ins.mes_preco) end  as mes_preco,
         (po.preco is not null)               as preco_da_obra,
         po.motivo                            as preco_motivo,
         -- preço da base é trazido para o INCC travado; verba vale o que foi digitado
         case when i.insumo_id is null then i.preco
              else coalesce(po.preco, ins.preco) * ir.indice / ii.indice end as preco_unit,
         r.arredondamento,
         i.obs, i.alterado_em, i.alterado_por
  from itens i
  join subapropriacoes s   on s.id = i.subapropriacao_id
  join revisoes r          on r.id = i.revisao_id
  join incc ir             on ir.mes = r.mes_incc
  left join insumos ins    on ins.id = i.insumo_id
  left join precos_obra po on po.revisao_id = i.revisao_id and po.insumo_id = i.insumo_id
  left join incc ii        on ii.mes = coalesce(po.mes_preco, ins.mes_preco)
  left join parametros pi  on pi.id = i.mult_param_id
  left join parametros ps  on ps.id = s.mult_param_id
) b
cross join lateral (
  -- o round(…, 6) tira a sujeira da divisão antes de arredondar para cima (2,0000000001 não vira 3)
  select case
    when b.unidade = 'UN' and b.tipo = 'insumo' and b.arredondamento = 'cima'
      then ceil(round(b.qtd * b.multiplicador * (1 + b.perda), 6))
    when b.unidade = 'UN' and b.tipo = 'insumo'
      then round(b.qtd * b.multiplicador * (1 + b.perda))
    else b.qtd * b.multiplicador * (1 + b.perda) end as qtd_total
) t;

create view pendencias with (security_invoker = true) as
  select c.revisao_id, c.apropriacao_id, c.subapropriacao_id, c.id as item_id, p.problema, c.nome as onde
  from itens_calc c cross join lateral unnest(c.problemas) as p(problema)
union all
  select s.revisao_id, s.apropriacao_id, s.id, null, 'sub_vazia', s.nome
  from subapropriacoes s
  where not exists (select 1 from itens i where i.subapropriacao_id = s.id)
union all
  select a.revisao_id, a.id, null, null, 'sem_sienge', a.numero || ' ' || a.nome
  from apropriacoes a
  where coalesce(trim(a.codigo_sienge), '') = ''
    and exists (select 1 from itens i join subapropriacoes s on s.id = i.subapropriacao_id where s.apropriacao_id = a.id)
union all
  select a.revisao_id, a.id, null, null, 'indicador_zero', a.numero || ' ' || a.nome
  from apropriacoes a left join parametros p on p.id = a.indicador_id
  where coalesce(p.valor, 0) = 0
    and exists (select 1 from itens i join subapropriacoes s on s.id = i.subapropriacao_id where s.apropriacao_id = a.id)
union all
  select r.id, null, null, null, 'aptos_diferentes',
         'Torres: ' || t.n || ' aptos · Tipos de apto: ' || q.n || ' aptos'
  from revisoes r
  cross join lateral (select coalesce(sum(aptos), 0) n from torres where revisao_id = r.id) t
  cross join lateral (select coalesce(sum(qtde), 0) n from tipos_apto where revisao_id = r.id) q
  where t.n <> q.n and t.n > 0 and q.n > 0;

create view apropriacoes_calc with (security_invoker = true) as
select a.*, coalesce(c.itens, 0)::int as itens, coalesce(c.material, 0) as material, coalesce(c.servico, 0) as servico,
       coalesce(c.material, 0) + coalesce(c.servico, 0) as total,
       coalesce(p.n, 0)::int as pendencias
from apropriacoes a
left join (
  select apropriacao_id, count(*) as itens,
         sum(total) filter (where classe = 'material') as material,
         sum(total) filter (where classe = 'servico')  as servico
  from itens_calc group by apropriacao_id
) c on c.apropriacao_id = a.id
left join (select apropriacao_id, count(*) as n from pendencias group by apropriacao_id) p on p.apropriacao_id = a.id;

create view revisoes_calc with (security_invoker = true) as
select r.*, o.nome as obra, o.cidade, o.ativa, i.indice as indice_incc,
       coalesce(c.itens, 0)::int as itens, coalesce(c.material, 0) as material, coalesce(c.servico, 0) as servico,
       coalesce(c.total, 0) as total, coalesce(p.n, 0)::int as pendencias,
       (select valor from parametros where revisao_id = r.id and chave = 'area_construida') as area_construida,
       (select valor from parametros where revisao_id = r.id and chave = 'aptos') as aptos
from revisoes r
join obras o on o.id = r.obra_id
join incc i on i.mes = r.mes_incc
left join (
  select revisao_id, count(*) as itens, sum(total) as total,
         sum(total) filter (where classe = 'material') as material,
         sum(total) filter (where classe = 'servico')  as servico
  from itens_calc group by revisao_id
) c on c.revisao_id = r.id
left join (select revisao_id, count(*) as n from pendencias group by revisao_id) p on p.revisao_id = r.id;

-- =============================================================================
-- Quem vê e quem edita
-- =============================================================================
create function minhas_obras() returns setof int
language sql stable security definer set search_path = public as $$
  select id from obras where (select tem('todas_obras'))
  union
  select uo.obra_id from usuario_obra uo join usuarios u on u.id = uo.usuario_id
   where u.id = auth.uid() and u.ativo
$$;

create function minhas_revisoes() returns setof int
language sql stable security definer set search_path = public as $$
  select id from revisoes where obra_id in (select minhas_obras())
$$;

-- revisão fechada não muda para ninguém
create function pode_editar_revisao(p_revisao int, p_permissao text) returns boolean
language sql stable security definer set search_path = public as $$
  select tem(p_permissao) and exists (
    select 1 from revisoes where id = p_revisao and situacao = 'edicao' and obra_id in (select minhas_obras()))
$$;

create function pode_editar_apropriacao(p_apropriacao int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from apropriacoes a join revisoes r on r.id = a.revisao_id
    where a.id = p_apropriacao and r.situacao = 'edicao' and r.obra_id in (select minhas_obras())
      and (tem('editar_todas')
           or (tem('editar_levantamento') and (a.responsavel_id is null or a.responsavel_id = auth.uid()))))
$$;

create function pode_editar_sub(p_sub int) returns boolean
language sql stable security definer set search_path = public as $$
  select pode_editar_apropriacao((select apropriacao_id from subapropriacoes where id = p_sub))
$$;

-- -----------------------------------------------------------------------------
-- Cria a obra com a R00, os parâmetros e as apropriações padrão
-- -----------------------------------------------------------------------------
create function criar_obra(p_nome text, p_cidade text, p_mes_incc date) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_obra int;
  v_revisao int;
begin
  if not tem('cad_obras') then
    raise exception 'Você não tem permissão para criar obras.';
  end if;
  insert into obras (nome, cidade) values (trim(p_nome), nullif(trim(p_cidade), '')) returning id into v_obra;
  if not tem('todas_obras') then
    insert into usuario_obra values (auth.uid(), v_obra);
  end if;
  insert into revisoes (obra_id, numero, mes_incc) values (v_obra, 0, p_mes_incc) returning id into v_revisao;
  insert into parametros (revisao_id, nome, grupo, unidade, chave, automatico, valor_texto)
    select v_revisao, nome, grupo, unidade, chave, automatico, case when nome = 'VERBA' then '1' end
    from parametros_padrao order by id;
  insert into apropriacoes (revisao_id, disciplina_id, padrao_id, numero, nome, codigo_sienge, grupo, indicador_id)
    select v_revisao, p.disciplina_id, p.id, p.numero, p.nome, p.codigo_sienge, p.grupo, pa.id
    from apropriacoes_padrao p
    left join parametros pa on pa.revisao_id = v_revisao and normalizar(pa.nome) = normalizar(p.indicador)
    where p.ativo order by p.id;
  return v_obra;
end $$;

-- -----------------------------------------------------------------------------
-- Copia uma subapropriação (com os itens) para outra apropriação, da mesma obra ou de outra.
-- De outra obra, o multiplicador é religado pelo nome do parâmetro. Se não existir lá,
-- fica vazio e vira pendência: a quantidade de aptos de uma obra nunca entra calada na outra.
-- -----------------------------------------------------------------------------
create function copiar_sub(p_sub int, p_apropriacao int, p_nome text default null) returns int
language plpgsql security invoker set search_path = public as $$
declare
  o subapropriacoes;
  v_revisao int;
  v_mesma boolean;
  v_nova int;
begin
  select * into o from subapropriacoes where id = p_sub;
  if not found then raise exception 'Subapropriação de origem não encontrada.'; end if;
  select revisao_id into v_revisao from apropriacoes where id = p_apropriacao;
  if v_revisao is null then raise exception 'Apropriação de destino não encontrada.'; end if;
  v_mesma := v_revisao = o.revisao_id;

  insert into subapropriacoes (apropriacao_id, nome, ordem, mult_param_id, mult_texto)
  values (
    p_apropriacao, coalesce(nullif(trim(p_nome), ''), o.nome),
    coalesce((select max(ordem) from subapropriacoes where apropriacao_id = p_apropriacao), 0) + 1,
    case when v_mesma then o.mult_param_id else (
      select d.id from parametros d join parametros og on normalizar(og.nome) = normalizar(d.nome)
      where og.id = o.mult_param_id and d.revisao_id = v_revisao) end,
    case when v_mesma then o.mult_texto end)
  returning id into v_nova;

  insert into itens (subapropriacao_id, ordem, tipo, classe, insumo_id, descricao, unidade, preco,
                     qtd_texto, mult_param_id, mult_texto, perda, perda_motivo, obs)
  select v_nova, i.ordem, case when i.insumo_id is null then 'verba' else 'insumo' end, i.classe, i.insumo_id,
         i.descricao, i.unidade, i.preco, i.qtd_texto,
         case when v_mesma then i.mult_param_id else (
           select d.id from parametros d join parametros og on normalizar(og.nome) = normalizar(d.nome)
           where og.id = i.mult_param_id and d.revisao_id = v_revisao) end,
         i.mult_texto, i.perda, i.perda_motivo, i.obs
  from itens i where i.subapropriacao_id = p_sub order by i.ordem, i.id;
  return v_nova;
end $$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table incc                enable row level security;
alter table disciplinas         enable row level security;
alter table insumos             enable row level security;
alter table apropriacoes_padrao enable row level security;
alter table parametros_padrao   enable row level security;
alter table obras               enable row level security;
alter table usuario_obra        enable row level security;
alter table revisoes            enable row level security;
alter table torres              enable row level security;
alter table tipos_apto          enable row level security;
alter table parametros          enable row level security;
alter table apropriacoes        enable row level security;
alter table subapropriacoes     enable row level security;
alter table itens               enable row level security;
alter table precos_obra         enable row level security;

create policy ler      on incc                for select to authenticated using ((select eh_usuario()));
create policy escrever on incc                for all    to authenticated using ((select tem('cad_base')))   with check ((select tem('cad_base')));
create policy ler      on disciplinas         for select to authenticated using ((select eh_usuario()));
create policy escrever on disciplinas         for all    to authenticated using ((select tem('cad_padrao'))) with check ((select tem('cad_padrao')));
create policy ler      on insumos             for select to authenticated using ((select eh_usuario()));
create policy escrever on insumos             for all    to authenticated using ((select tem('cad_base')))   with check ((select tem('cad_base')));
create policy ler      on apropriacoes_padrao for select to authenticated using ((select eh_usuario()));
create policy escrever on apropriacoes_padrao for all    to authenticated using ((select tem('cad_padrao'))) with check ((select tem('cad_padrao')));
create policy ler      on parametros_padrao   for select to authenticated using ((select eh_usuario()));

create policy ler      on obras        for select to authenticated using (id in (select minhas_obras()) or (select tem('usuarios')));
create policy editar   on obras        for update to authenticated using ((select tem('cad_obras')) and id in (select minhas_obras())) with check ((select tem('cad_obras')));
create policy excluir  on obras        for delete to authenticated using ((select tem('cad_obras')) and id in (select minhas_obras()));
create policy ler      on usuario_obra for select to authenticated using (usuario_id = auth.uid() or (select tem('usuarios')));
create policy escrever on usuario_obra for all    to authenticated using ((select tem('usuarios'))) with check ((select tem('usuarios')));

create policy ler      on revisoes for select to authenticated using (obra_id in (select minhas_obras()));
create policy editar   on revisoes for update to authenticated using (pode_editar_revisao(id, 'editar_dados')) with check (situacao = 'edicao');

create policy ler      on torres     for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy escrever on torres     for all    to authenticated using (pode_editar_revisao(revisao_id, 'editar_dados')) with check (pode_editar_revisao(revisao_id, 'editar_dados'));
create policy ler      on tipos_apto for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy escrever on tipos_apto for all    to authenticated using (pode_editar_revisao(revisao_id, 'editar_dados')) with check (pode_editar_revisao(revisao_id, 'editar_dados'));
create policy ler      on parametros for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy criar    on parametros for insert to authenticated with check (pode_editar_revisao(revisao_id, 'editar_dados') and chave is null);
create policy editar   on parametros for update to authenticated using (pode_editar_revisao(revisao_id, 'editar_dados')) with check (pode_editar_revisao(revisao_id, 'editar_dados'));
create policy excluir  on parametros for delete to authenticated using (pode_editar_revisao(revisao_id, 'editar_dados') and chave is null);

create policy ler      on apropriacoes for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy criar    on apropriacoes for insert to authenticated with check (pode_editar_revisao(revisao_id, 'estrutura'));
create policy editar   on apropriacoes for update to authenticated
  using (pode_editar_revisao(revisao_id, 'estrutura') or pode_editar_apropriacao(id))
  with check (revisao_id in (select minhas_revisoes()));
create policy excluir  on apropriacoes for delete to authenticated using (pode_editar_revisao(revisao_id, 'estrutura'));

create policy ler      on subapropriacoes for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy escrever on subapropriacoes for all    to authenticated using (pode_editar_apropriacao(apropriacao_id)) with check (pode_editar_apropriacao(apropriacao_id));
create policy ler      on itens           for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy escrever on itens           for all    to authenticated using (pode_editar_sub(subapropriacao_id)) with check (pode_editar_sub(subapropriacao_id));
create policy ler      on precos_obra     for select to authenticated using (revisao_id in (select minhas_revisoes()));
create policy escrever on precos_obra     for all    to authenticated using (pode_editar_revisao(revisao_id, 'editar_dados')) with check (pode_editar_revisao(revisao_id, 'editar_dados'));

-- quem só edita o levantamento muda a situação da apropriação, mas não a estrutura dela
create function proteger_apropriacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not tem('estrutura')
     and (to_jsonb(new) - 'situacao') <> (to_jsonb(old) - 'situacao') then
    raise exception 'Você só pode mudar a situação desta apropriação.';
  end if;
  return new;
end $$;
create trigger proteger before update on apropriacoes for each row execute function proteger_apropriacao();

-- -----------------------------------------------------------------------------
-- Liberações (o projeto do Supabase é criado sem liberação automática)
-- -----------------------------------------------------------------------------
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

revoke insert, update, delete on permissoes, parametros_padrao, historico from authenticated;
revoke execute on function permissoes_de(uuid) from authenticated;
revoke insert, update on perfis from authenticated;
grant insert (nome, permissoes), update (nome, permissoes) on perfis to authenticated;
-- obra e revisão nascem só por criar_obra(); fechar revisão é da etapa 3
revoke insert on obras, revisoes from authenticated;
revoke delete, update on revisoes from authenticated;
grant update (mes_incc) on revisoes to authenticated;

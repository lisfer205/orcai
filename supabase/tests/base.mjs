// Postgres em memória (PGlite) com o que o Supabase já traz pronto: schema auth, auth.uid() e papéis.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export async function criarBanco(pasta) {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(`
    create role authenticated nologin; create role anon nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text unique, encrypted_password text, updated_at timestamptz);
    create table auth.identities (user_id uuid references auth.users, provider text, identity_data jsonb default '{}', updated_at timestamptz);
    create schema extensions; create extension pgcrypto schema extensions;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
    grant usage on schema public to anon;
  `)
  const migracoes = readdirSync(pasta).filter(f => f.endsWith('.sql')).sort()
  for (const m of migracoes) await db.exec(readFileSync(join(pasta, m), 'utf8'))
  console.log('migrações aplicadas:', migracoes.join(', '))
  return db
}

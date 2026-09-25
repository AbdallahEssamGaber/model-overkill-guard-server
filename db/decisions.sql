-- One row per /jev/evaluate. Never holds prompt text or previous messages.
create table if not exists public.decisions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_email text not null,
  message_count int,
  current_model text,
  current_effort text,
  current_thinking boolean,
  pinned boolean,
  tier text,
  depth text,
  tier_confidence float,
  depth_confidence float,
  thinking_noul float,
  needs_context_noul float,
  recommended_model text,
  recommended_effort text,
  recommended_thinking boolean,
  should_switch boolean,
  add_context_line boolean,
  reason text,
  save_usage_mode boolean,
  latency_ms int,
  outcome text not null default 'pending'
);

-- Only the server (service role) touches this table; RLS with no policies blocks anon/authenticated keys.
alter table public.decisions enable row level security;

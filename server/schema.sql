-- Safe to run again: it only adds what is missing.
create table if not exists players (
  id text primary key,          -- hash of the key kept on the player's device
  name text,
  folded text unique,           -- the name without capitals, accents or spaces, so lookalikes clash
  since timestamptz not null default now()
);

create table if not exists rounds (
  player text not null,
  id text not null,             -- the date of a daily puzzle, or a random id
  day text,                     -- null for unlimited puzzles
  answer text not null,
  used jsonb not null,
  pings int not null,
  ms int not null,
  status text not null,
  run int not null,             -- unlimited: wins in a row up to and including this round
  since timestamptz not null default now(),
  primary key (player, id)
);

create index if not exists rounds_by_day on rounds (day) where status = 'won';
create index if not exists rounds_by_run on rounds (run desc) where day is null;
create unique index if not exists one_open_round on rounds (player) where day is null and status = 'playing';

-- How often one connection has asked for changes lately. The key holds a hash, never an address.
create table if not exists counts (
  key text primary key,
  n int not null,
  until timestamptz not null
);
create index if not exists counts_by_until on counts (until);

-- Invented daily puzzles, kept from the first visit on so that nobody gets a different one.
create table if not exists days (
  day text primary key,
  answer text not null,
  puzzle jsonb not null
);

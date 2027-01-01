-- docs/DATABASE_SCHEMA.md explains each table.
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
    id             uuid PRIMARY KEY,
    name           citext NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 3 AND 20),
    email          citext UNIQUE CHECK (char_length(email) <= 254),
    password_hash  text,
    google_subject text UNIQUE,
    guest          boolean NOT NULL DEFAULT false,
    moderator      boolean NOT NULL DEFAULT false,
    banned_until   timestamptz,
    muted_until    timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    last_seen_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (guest OR password_hash IS NOT NULL OR google_subject IS NOT NULL)
);
CREATE INDEX users_idle_guests ON users (last_seen_at) WHERE guest;

CREATE TABLE player_profiles (
    user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    avatar  smallint NOT NULL DEFAULT 0 CHECK (avatar BETWEEN 0 AND 255),
    banner  smallint NOT NULL DEFAULT 0 CHECK (banner BETWEEN 0 AND 255)
);

CREATE TABLE player_settings (
    user_id    uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    settings   jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Tokens are random and stored only as SHA-256.
CREATE TABLE sessions (
    id                uuid PRIMARY KEY,
    user_id           uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    refresh_hash      bytea NOT NULL UNIQUE,
    previous_hash     bytea UNIQUE,
    created_at        timestamptz NOT NULL DEFAULT now(),
    rotated_at        timestamptz NOT NULL DEFAULT now(),
    expires_at        timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE access_tokens (
    hash       bytea PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX access_tokens_session ON access_tokens (session_id);
CREATE INDEX access_tokens_expiry ON access_tokens (expires_at);

-- One row for each pair, the smaller id first.
CREATE TABLE friendships (
    low        uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    high       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    asked_by   uuid NOT NULL,
    accepted   boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (low, high),
    CHECK (low < high),
    CHECK (asked_by IN (low, high))
);
CREATE INDEX friendships_high ON friendships (high);

CREATE TABLE blocks (
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    blocked_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    PRIMARY KEY (user_id, blocked_id),
    CHECK (user_id <> blocked_id)
);

CREATE TABLE seasons (
    id         serial PRIMARY KEY,
    name       text NOT NULL,
    starts_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO seasons (name) VALUES ('Season 1');

CREATE TABLE rankings (
    season_id  integer NOT NULL REFERENCES seasons,
    mode       text NOT NULL,
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    rating     double precision NOT NULL,
    deviation  double precision NOT NULL,
    volatility double precision NOT NULL,
    games      integer NOT NULL DEFAULT 0,
    victories  integer NOT NULL DEFAULT 0,
    PRIMARY KEY (season_id, mode, user_id)
);
CREATE INDEX rankings_board ON rankings (season_id, mode, rating DESC);
CREATE INDEX rankings_user ON rankings (user_id);

CREATE TABLE matches (
    id          uuid PRIMARY KEY,
    -- Which server process runs it, so that the same one resumes it after a crash.
    server      text NOT NULL,
    mode        text NOT NULL,
    ranked      boolean NOT NULL,
    status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished', 'failed')),
    -- Words given to sod_world_new, and the module that ran them.
    config      integer[] NOT NULL,
    engine      text NOT NULL,
    -- The MatchInfo and public flag needed to resume.
    setup       jsonb NOT NULL,
    map         smallint NOT NULL,
    started_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz,
    ticks       integer,
    reason      text,
    winner_team smallint
);
CREATE INDEX matches_running ON matches (server) WHERE status = 'running';

CREATE TABLE match_players (
    match_id       uuid NOT NULL REFERENCES matches ON DELETE CASCADE,
    slot           smallint NOT NULL,
    user_id        uuid REFERENCES users ON DELETE SET NULL,
    computer       boolean NOT NULL,
    team           smallint NOT NULL,
    color          smallint NOT NULL,
    outcome        text CHECK (outcome IN ('victory', 'defeat', 'draw')),
    score          integer NOT NULL DEFAULT 0,
    kills          integer NOT NULL DEFAULT 0,
    losses         integer NOT NULL DEFAULT 0,
    buildings_lost integer NOT NULL DEFAULT 0,
    rating_before  integer,
    rating_after   integer,
    PRIMARY KEY (match_id, slot)
);
CREATE INDEX match_players_user ON match_players (user_id, match_id DESC);

-- Commands of running matches, flushed every second. Folded into one replay object at the end.
CREATE TABLE match_log (
    match_id  uuid NOT NULL REFERENCES matches ON DELETE CASCADE,
    part      integer NOT NULL,
    last_tick integer NOT NULL,
    entries   bytea NOT NULL,
    PRIMARY KEY (match_id, part)
);

CREATE TABLE match_checkpoints (
    match_id   uuid PRIMARY KEY REFERENCES matches ON DELETE CASCADE,
    tick       integer NOT NULL,
    -- How many logged commands the saved world already contains.
    applied    integer NOT NULL,
    object_key text NOT NULL
);

CREATE TABLE replay_metadata (
    match_id   uuid PRIMARY KEY REFERENCES matches ON DELETE CASCADE,
    object_key text NOT NULL,
    bytes      integer NOT NULL,
    sha256     text NOT NULL,
    engine     text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE player_statistics (
    user_id        uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    matches        integer NOT NULL DEFAULT 0,
    victories      integer NOT NULL DEFAULT 0,
    defeats        integer NOT NULL DEFAULT 0,
    draws          integer NOT NULL DEFAULT 0,
    kills          integer NOT NULL DEFAULT 0,
    losses         integer NOT NULL DEFAULT 0,
    buildings_lost integer NOT NULL DEFAULT 0,
    seconds_played integer NOT NULL DEFAULT 0
);

CREATE TABLE achievements (
    id     text PRIMARY KEY,
    -- Single player runs in the browser, so its achievements are the player's word. Online ones only the server gives.
    online boolean NOT NULL
);
INSERT INTO achievements (id, online) VALUES
    ('online_first_victory', true),
    ('online_ten_victories', true),
    ('online_hundred_victories', true),
    ('online_ranked_debut', true),
    ('online_team_victory', true),
    ('online_giant_slayer', true);

CREATE TABLE player_achievements (
    user_id        uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    achievement_id text NOT NULL REFERENCES achievements,
    earned_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE campaign_progress (
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    mission    text NOT NULL,
    stars      smallint NOT NULL CHECK (stars BETWEEN 0 AND 3),
    best_ticks integer CHECK (best_ticks > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, mission)
);

CREATE TABLE saved_games (
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    slot       text NOT NULL,
    object_key text NOT NULL,
    sha256     text NOT NULL,
    bytes      integer NOT NULL,
    details    jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, slot)
);

CREATE TABLE maps (
    id          uuid PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    name        text NOT NULL,
    description text NOT NULL,
    size        integer NOT NULL,
    object_key  text NOT NULL,
    sha256      text NOT NULL,
    bytes       integer NOT NULL,
    public      boolean NOT NULL,
    downloads   integer NOT NULL DEFAULT 0,
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX maps_public ON maps (downloads DESC, id) WHERE public;
CREATE INDEX maps_user ON maps (user_id);

CREATE TABLE reports (
    id          uuid PRIMARY KEY,
    reporter_id uuid REFERENCES users ON DELETE SET NULL,
    user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    reason      text NOT NULL,
    details     text NOT NULL,
    -- What the server saw the reported player write, never what the reporter claims.
    chat        text[] NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);
CREATE INDEX reports_open ON reports (created_at) WHERE resolved_at IS NULL;

-- Audit log. Rows are never changed, and they outlive the accounts they name.
CREATE TABLE moderation_actions (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    moderator_id uuid,
    user_id      uuid NOT NULL,
    action       text NOT NULL,
    reason       text NOT NULL,
    hours        integer,
    report_id    uuid,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_actions_user ON moderation_actions (user_id);

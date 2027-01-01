-- Places, experience, weekly missions and what they open. docs/DATABASE_SCHEMA.md explains each table.
ALTER TABLE player_profiles
    ADD COLUMN title      text NOT NULL DEFAULT '',
    -- The level follows from it.
    ADD COLUMN experience integer NOT NULL DEFAULT 0,
    -- Weeks with every mission done.
    ADD COLUMN full_weeks integer NOT NULL DEFAULT 0;

-- The best rating after the placement matches. What it opened stays open in later seasons.
ALTER TABLE rankings ADD COLUMN peak double precision;

ALTER TABLE match_players
    -- 0 when the match ended before it was decided.
    ADD COLUMN place           smallint NOT NULL DEFAULT 0,
    ADD COLUMN conquests       integer NOT NULL DEFAULT 0,
    ADD COLUMN experience      integer NOT NULL DEFAULT 0,
    -- Everybody in a ranked match is rated against what the others were worth when it began.
    ADD COLUMN start_rating    double precision,
    ADD COLUMN start_deviation double precision;

CREATE TABLE weekly_missions (
    user_id  uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    week     integer NOT NULL,
    mission  text NOT NULL,
    progress integer NOT NULL,
    PRIMARY KEY (user_id, week, mission)
);

INSERT INTO achievements (id, online) VALUES ('online_last_realm', true), ('online_full_week', true);

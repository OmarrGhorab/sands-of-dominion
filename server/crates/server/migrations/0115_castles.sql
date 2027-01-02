-- Castles that players build for others to break, and who tried. See docs/decisions/0116-a-score-nobody-can-write.md.
CREATE TABLE castles (
    code        text PRIMARY KEY,
    -- Empty for the castles of the lords, which come from the game's own data.
    user_id     uuid REFERENCES users ON DELETE CASCADE,
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    land        smallint NOT NULL,
    plan        jsonb NOT NULL,
    -- The attacks of the lords' armies when it was published.
    trial       jsonb NOT NULL DEFAULT '[]',
    -- Which version of prices and rules it was measured with.
    rules       integer NOT NULL,
    -- What its trial left standing, in ticks. Attacks can only lower `survived`.
    trial_ticks integer NOT NULL,
    survived    integer NOT NULL,
    broken      boolean NOT NULL,
    attempts    integer NOT NULL DEFAULT 0,
    breaks      integer NOT NULL DEFAULT 0,
    held        integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX castles_user ON castles (user_id);
CREATE INDEX castles_board ON castles (rules, survived DESC, held DESC, created_at);

CREATE TABLE castle_attacks (
    match_id uuid PRIMARY KEY REFERENCES matches ON DELETE CASCADE,
    castle   text NOT NULL REFERENCES castles ON DELETE CASCADE,
    user_id  uuid REFERENCES users ON DELETE SET NULL,
    side     smallint NOT NULL,
    troops   jsonb NOT NULL,
    men      integer NOT NULL,
    -- Empty until the attack is over.
    fell     boolean,
    ticks    integer,
    lost     integer,
    -- Whether it says something about the castle.
    counts   boolean NOT NULL DEFAULT false
);
CREATE INDEX castle_attacks_castle ON castle_attacks (castle, match_id DESC);
CREATE INDEX castle_attacks_user ON castle_attacks (user_id) WHERE fell;

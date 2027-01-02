-- Two people may share a castle. The second one has a row with the same slot and chair 1, so that history, statistics and
-- rewards follow both. What is said about the realm itself is the same in both rows.
ALTER TABLE match_players ADD COLUMN chair smallint NOT NULL DEFAULT 0;
ALTER TABLE match_players DROP CONSTRAINT match_players_pkey, ADD PRIMARY KEY (match_id, slot, chair);

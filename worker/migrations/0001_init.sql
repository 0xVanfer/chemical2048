-- Leaderboard schema, first version.
--
-- Four tables: one subject per machine, one row per stored result on a level board, one row per
-- stored result on an endless board, and a settings table for the rules an operator changes while the
-- service runs.
--
-- A result row is keyed by the subject, the board key and the configuration ID of the board version.
-- The configuration ID belongs in the key because editing a level's parameters produces a second
-- board of the same name, and the history of the first one is kept: with the key alone, publishing a
-- changed level would erase every result on the old version.
--
-- The waste ratio is stored as parts per million, an integer. It is the ranking key, and the ranking
-- has to answer "are these two exactly equal, and therefore sharing a rank" — a question a float
-- cannot answer reliably. The raw atom counts are stored beside it so a reader can see the numbers a
-- ratio came from.

CREATE TABLE subjects (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash    TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE level_results (
  subject_id    INTEGER NOT NULL,
  level_key     TEXT    NOT NULL,
  config_id     TEXT    NOT NULL,
  waste_ppm     INTEGER NOT NULL,
  wasted_atoms  INTEGER NOT NULL,
  total_atoms   INTEGER NOT NULL,
  best_steps    INTEGER NOT NULL,
  achieved_at   INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (subject_id, level_key, config_id)
);

CREATE INDEX idx_level_board ON level_results (config_id, achieved_at);

CREATE TABLE endless_results (
  subject_id    INTEGER NOT NULL,
  preset_key    TEXT    NOT NULL,
  config_id     TEXT    NOT NULL,
  family_x      INTEGER NOT NULL,
  waste_ppm     INTEGER NOT NULL,
  wasted_atoms  INTEGER NOT NULL,
  total_atoms   INTEGER NOT NULL,
  best_steps    INTEGER NOT NULL,
  achieved_at   INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (subject_id, preset_key, config_id)
);

CREATE INDEX idx_endless_board ON endless_results (config_id, achieved_at);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES ('boardOpen', 'true');
INSERT INTO settings (key, value) VALUES ('pageSize', '50');
INSERT INTO settings (key, value) VALUES ('maxRows', '5000');

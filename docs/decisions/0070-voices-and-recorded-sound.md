# 0070: Voices, sounds and music are recordings made by models

**Status:** accepted, 2027-01-02. Replaces [0034](0034-synthesized-sound.md), except for the signals of the interface.

The brief asks for unit voices, and oscillators can't speak. Sounds built from them were also the part of a battle that
sounded least like one.

**Decision.** Speech, sounds and music are files, made in the studio by open models whose licenses allow selling the game:

| What | Model, license | Made by | Files |
|---|---|---|---|
| 164 spoken lines in 15 voices, in English and in Egyptian Arabic | VoxCPM2, Apache-2.0 | `studio/voices/record.py` | `client/public/voices` |
| 28 sounds of the world in several takes | MOSS-SoundEffect v2.0, Apache-2.0 | `studio/sounds/make.py` | `client/public/sounds` |
| 11 pieces of music for six moods | ACE-Step 1.5 XL Turbo, MIT | `studio/music/compose.py` | `client/public/music` |

- **Voices are invented.** Each one is made from a description in `studio/voices/cast.json`, never from a recording of a person.
  The credits say that models made them.
- **The text is the script.** `localization/speech.ts` holds what is said in both languages. Hints and briefings are
  spoken from their own texts. `studio/voices/recorded.json` keeps the text of every recording, and a test fails when a line
  was changed without being recorded again.
- **Arabic is Egyptian.** People in the game speak as people in Cairo do, and what is spoken is written the same way: the hints,
  the briefings and the words of the rulers. Buttons and explanations stay in formal Arabic. Speech recognizers accept any
  accent, so two classifiers of Arabic dialects listen as well. VoxCPM2 is the one model we found that may be used in a game for
  sale and that Egyptian listeners rate as Egyptian as real speech ([study](https://arxiv.org/abs/2612.01343)). It keeps the
  accent when it goes on from a sample whose text it knows, and when a soldier says all the short answers in one breath, to be
  cut apart afterwards.
- **One voice at a time.** `audio/speech.ts` decides: a soldier's answer gives way to a ruler, the news and a story, and those
  wait for each other for up to nine seconds. Under them, music and the world are turned down.
- **Nobody needs to hear it.** What the narrator says stands on the screen already. Rulers appear with their face and their
  words. Soldiers' answers are written out when captions are on.
- Music is unpacked while it plays, because a whole piece takes 40 MB in memory. It is fetched in one go all the same: the
  store for playing without a network ([0069](0069-play-without-a-network.md)) can't answer requests for parts. Everything
  else is loaded when it is first needed. A missing file costs its sound, not the game.

**Alternatives.** Recorded libraries: BigSoundBank and OpenGameArt ask that programs like ours don't download from them, and
Freesound wants an account. Actors: later, behind the same file names. The browser's own speech: another voice on every
computer, and none on some. Other models for Arabic: OmniVoice, VoiceTut, Habibi, XTTS and Fish Speech don't allow commercial
use, and Chatterbox sounds Levantine.

**Consequences.** The makers of these files could not listen to them. A speech recognizer checked every line, a model
that matches sounds to words checked every sound, and measurements checked level, clipping and likeness to the voice, but
taste needs an ear. Any file can be made again alone.

# 0033: One save format for the browser and for files

**Status:** accepted, 2027-01-01

**Decision.** `SODS`, format version, header length, a JSON header, then the engine's bytes compressed with gzip. The
header holds what the list shows and a SHA-256 of the compressed bytes. IndexedDB keeps the same bytes, so export is a
copy and import runs the same checks as loading. Details are stored a second time in their own table, so the list never
reads worlds. One quick slot and three rotating automatic slots exist beside named saves.

**Consequences.** The checksum finds damage, not cheating. Whether a world from an older engine can be read is for the
engine to decide; `simulation` in the header carries its ABI version.

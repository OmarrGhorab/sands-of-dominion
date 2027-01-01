# 0031: Four open fonts, Latin digits in both languages

**Status:** accepted, 2027-01-01

**Decision.** Almendra and Aref Ruqaa for titles, Alegreya Sans and Almarai for text, self-hosted as `woff2` subsets.
Almarai supplies only digits and punctuation besides Arabic, so Latin names inside Arabic text look like the rest of the
game. Arabic uses Latin digits, as in the approved design. Numbers with signs or slashes are wrapped in direction
isolates, or the sign would jump to the wrong side.

**Consequences.** Names in scripts outside Latin and Arabic fall back to a system font.

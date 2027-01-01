//! Reads the section layout of a view written by `sod_view`.
use crate::generated::{self as g, view_header as h};
use crate::wire::WireError;
use std::ops::Range;

/// A 512 x 512 map with every tile, thousands of entities and all players stays well below this.
pub const MAX_VIEW_WORDS: usize = 4 << 20;

/// How the words of a record are best compared: as one number, or byte by byte because several fields share the word.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Column {
    Number,
    Packed,
}
use Column::{Number, Packed};

pub const UNIT: [Column; g::unit::WORDS] = [Number, Packed, Number, Number, Packed, Packed];
pub const BUILDING: [Column; g::building::WORDS] = [Number, Packed, Packed, Packed, Packed];
pub const PROJECTILE: [Column; g::projectile::WORDS] = [Number, Packed, Number, Number, Number, Number, Packed];
pub const EVENT: [Column; g::event::WORDS] = [Number, Packed, Number, Number, Number];
pub const TILE: [Column; g::tile::WORDS] = [Number, Packed];

/// Word ranges of each section.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Layout {
    pub units: Range<usize>,
    pub buildings: Range<usize>,
    pub projectiles: Range<usize>,
    pub events: Range<usize>,
    pub tiles: Range<usize>,
    pub fog: Range<usize>,
    pub players: Range<usize>,
}

impl Layout {
    /// The layout a header announces. Fails on negative or absurd counts, so the result is safe to allocate.
    pub fn from_header(header: &[i32]) -> Result<Self, WireError> {
        if header.len() < h::WORDS {
            return Err(WireError::Truncated);
        }
        let mut end = h::WORDS;
        let mut section = |count: usize, words: usize| {
            let count = usize::try_from(header[count]).map_err(|_| WireError::Invalid("negative count"))?;
            let start = end;
            end = count
                .checked_mul(words)
                .and_then(|n| n.checked_add(start))
                .filter(|&n| n <= MAX_VIEW_WORDS)
                .ok_or(WireError::Invalid("view too large"))?;
            Ok(start..end)
        };
        Ok(Self {
            units: section(h::UNITS, g::unit::WORDS)?,
            buildings: section(h::BUILDINGS, g::building::WORDS)?,
            projectiles: section(h::PROJECTILES, g::projectile::WORDS)?,
            events: section(h::EVENTS, g::event::WORDS)?,
            tiles: section(h::TILES, g::tile::WORDS)?,
            fog: section(h::FOG_WORDS, 1)?,
            players: section(h::PLAYERS, g::player::WORDS)?,
        })
    }

    pub fn of(view: &[i32]) -> Result<Self, WireError> {
        let layout = Self::from_header(view)?;
        if layout.words() != view.len() {
            return Err(WireError::Invalid("view length does not match its header"));
        }
        Ok(layout)
    }

    pub fn words(&self) -> usize {
        self.players.end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The column tables are written by hand, so hold them to the schema the engine is generated from.
    #[test]
    fn columns_match_the_interface_schema() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../shared/schemas/interface.json");
        let schema: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        for (record, columns) in [
            ("Unit", &UNIT[..]),
            ("Building", &BUILDING),
            ("Projectile", &PROJECTILE),
            ("Event", &EVENT),
            ("Tile", &TILE),
        ] {
            let expected: Vec<Column> = schema["records"][record]
                .as_array()
                .unwrap()
                .iter()
                .map(|word| match word.as_array() {
                    Some(fields) if fields.len() > 1 => Packed,
                    _ => Number,
                })
                .collect();
            assert_eq!(columns, expected, "{record}");
        }
    }

    #[test]
    fn refuses_counts_that_do_not_add_up() {
        let mut view = vec![0; h::WORDS];
        assert!(Layout::of(&view).is_ok());
        view[h::UNITS] = 1;
        assert!(Layout::of(&view).is_err());
        view[h::UNITS] = -1;
        assert!(Layout::from_header(&view).is_err());
        view[h::UNITS] = i32::MAX;
        assert!(Layout::from_header(&view).is_err());
    }
}

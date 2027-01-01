//! Encodes a view as its difference from the previous view on the same connection.
//!
//! Units, buildings and projectiles are matched to the base by id. Events and tiles are already differences, so they
//! travel whole. Each record is compared with its base record, or with a predicted one when it is new; a mask byte says
//! which words differ and the differences follow column by column, which is what makes them compress well.
//! docs/NETWORK_PROTOCOL.md describes the bytes. `client/src/network/online/delta.ts` is the matching decoder.
use crate::generated::{unit, view_header as h};
use crate::view::{self, Column, Layout};
use crate::wire::{Reader, WireError, Writer};
use std::collections::HashMap;
use std::ops::Range;

const WIDEST: usize = 7;
type Record = [i32; WIDEST];

/// Writes `next` relative to `base`. An empty base makes a full view.
pub fn encode(base: &[i32], next: &[i32]) -> Result<Vec<u8>, WireError> {
    let to = Layout::of(next)?;
    let from = if base.is_empty() {
        Layout::default()
    } else {
        Layout::of(base)?
    };
    let mut out = Writer::default();
    for (i, word) in next[..h::WORDS].iter().enumerate() {
        out.signed(word.wrapping_sub(base.get(i).copied().unwrap_or(0)));
    }
    let keyed = |out: &mut Writer, columns: &[Column], a: &Range<usize>, b: &Range<usize>| {
        encode_keyed(out, columns, &base[a.clone()], &next[b.clone()]);
    };
    keyed(&mut out, &view::UNIT, &from.units, &to.units);
    keyed(&mut out, &view::BUILDING, &from.buildings, &to.buildings);
    keyed(&mut out, &view::PROJECTILE, &from.projectiles, &to.projectiles);
    let tick = next[h::TICK];
    encode_columns(&mut out, &view::EVENT, &next[to.events], |_, _| starting_at(tick));
    encode_columns(&mut out, &view::TILE, &next[to.tiles], |_, previous| following(previous));
    encode_words(&mut out, Column::Packed, &base[from.fog], &next[to.fog]);
    encode_words(&mut out, Column::Number, &base[from.players], &next[to.players]);
    Ok(out.bytes)
}

/// Rebuilds the view. `base` must be the exact view the encoder used.
pub fn apply(base: &[i32], delta: &[u8]) -> Result<Vec<i32>, WireError> {
    let from = if base.is_empty() {
        Layout::default()
    } else {
        Layout::of(base)?
    };
    let mut input = Reader::new(delta);
    let mut header = [0; h::WORDS];
    for (i, word) in header.iter_mut().enumerate() {
        *word = base.get(i).copied().unwrap_or(0).wrapping_add(input.signed()?);
    }
    let to = Layout::from_header(&header)?;
    let mut next = vec![0; to.words()];
    next[..h::WORDS].copy_from_slice(&header);
    decode_keyed(&mut input, &view::UNIT, &base[from.units], &mut next[to.units])?;
    decode_keyed(&mut input, &view::BUILDING, &base[from.buildings], &mut next[to.buildings])?;
    decode_keyed(
        &mut input,
        &view::PROJECTILE,
        &base[from.projectiles],
        &mut next[to.projectiles],
    )?;
    let tick = header[h::TICK];
    decode_columns(&mut input, &view::EVENT, &mut next[to.events], |_, _| starting_at(tick))?;
    decode_columns(&mut input, &view::TILE, &mut next[to.tiles], |_, previous| {
        following(previous)
    })?;
    decode_words(&mut input, Column::Packed, &base[from.fog], &mut next[to.fog])?;
    decode_words(&mut input, Column::Number, &base[from.players], &mut next[to.players])?;
    input.finish()?;
    Ok(next)
}

fn starting_at(first: i32) -> Record {
    let mut record = [0; WIDEST];
    record[0] = first;
    record
}

/// New ids and tile indices usually count up by one.
fn following(previous: Option<i32>) -> Record {
    starting_at(previous.map_or(0, |id| id.wrapping_add(1)))
}

fn base_record(base: &[i32], index: usize, words: usize) -> Record {
    let mut record = [0; WIDEST];
    record[..words].copy_from_slice(&base[index * words..][..words]);
    record
}

/// Runs of records: `length << 1 | 1` for new ones, `length << 1` and a jump in the base for known ones.
fn encode_keyed(out: &mut Writer, columns: &[Column], base: &[i32], next: &[i32]) {
    let words = columns.len();
    let known: HashMap<i32, usize> = base.chunks_exact(words).enumerate().map(|(i, r)| (r[0], i)).collect();
    let sources: Vec<Option<usize>> = next.chunks_exact(words).map(|r| known.get(&r[0]).copied()).collect();
    let mut cursor = 0;
    let mut at = 0;
    while at < sources.len() {
        let first = sources[at];
        let length = sources[at..]
            .iter()
            .enumerate()
            .take_while(|(i, source)| **source == first.map(|index| index + i))
            .count();
        match first {
            None => out.unsigned((length as u32) << 1 | 1),
            Some(index) => {
                out.unsigned((length as u32) << 1);
                out.signed(index as i32 - cursor as i32);
                cursor = index + length;
            }
        }
        at += length;
    }
    encode_columns(out, columns, next, |i, previous| match sources[i] {
        Some(index) => base_record(base, index, words),
        None => following(previous),
    });
}

fn decode_keyed(input: &mut Reader, columns: &[Column], base: &[i32], next: &mut [i32]) -> Result<(), WireError> {
    let words = columns.len();
    let (known, count) = (base.len() / words, next.len() / words);
    let mut sources: Vec<Option<usize>> = Vec::with_capacity(count);
    let mut cursor = 0i64;
    while sources.len() < count {
        let run = input.unsigned()?;
        let length = (run >> 1) as usize;
        if length == 0 || length > count - sources.len() {
            return Err(WireError::Invalid("run length"));
        }
        if run & 1 == 1 {
            sources.extend(std::iter::repeat_n(None, length));
            continue;
        }
        let first = cursor + i64::from(input.signed()?);
        cursor = first + length as i64;
        if first < 0 || cursor > known as i64 {
            return Err(WireError::Invalid("reference outside the base view"));
        }
        sources.extend((first as usize..cursor as usize).map(Some));
    }
    decode_columns(input, columns, next, |i, previous| match sources[i] {
        Some(index) => base_record(base, index, words),
        None => following(previous),
    })
}

/// `predict(index, id of the previous record)` gives the record to compare with. It may use the previous id because the
/// id column is always decoded first.
fn encode_columns(out: &mut Writer, columns: &[Column], next: &[i32], predict: impl Fn(usize, Option<i32>) -> Record) {
    let words = columns.len();
    let mut previous = None;
    let mut rows = Vec::with_capacity(next.len() / words);
    for (i, record) in next.chunks_exact(words).enumerate() {
        let base = predict(i, previous);
        previous = Some(record[0]);
        let mask = (0..words).fold(0u8, |mask, c| mask | u8::from(record[c] != base[c]) << c);
        out.bytes.push(mask);
        rows.push((mask, base));
    }
    for (c, column) in columns.iter().enumerate() {
        let changed = || {
            rows.iter()
                .enumerate()
                .filter(move |(_, (mask, _))| mask >> c & 1 == 1)
                .map(move |(i, (_, base))| (next[i * words + c], base[c]))
        };
        match column {
            Column::Number => changed().for_each(|(now, was)| out.signed(now.wrapping_sub(was))),
            Column::Packed => {
                for byte in 0..4 {
                    out.bytes
                        .extend(changed().map(|(now, was)| ((now ^ was) >> (byte * 8)) as u8));
                }
            }
        }
    }
}

fn decode_columns(
    input: &mut Reader,
    columns: &[Column],
    next: &mut [i32],
    predict: impl Fn(usize, Option<i32>) -> Record,
) -> Result<(), WireError> {
    let words = columns.len();
    let masks = input.take(next.len() / words)?;
    if masks.iter().any(|mask| u32::from(*mask) >> words != 0) {
        return Err(WireError::Invalid("record mask"));
    }
    let mut previous = None;
    for (i, mask) in masks.iter().enumerate() {
        let mut record = predict(i, previous);
        if mask & 1 == 1 {
            record[0] = record[0].wrapping_add(input.signed()?);
        }
        previous = Some(record[0]);
        next[i * words..][..words].copy_from_slice(&record[..words]);
    }
    for (c, column) in columns.iter().enumerate().skip(1) {
        let changed = || {
            masks
                .iter()
                .enumerate()
                .filter(move |(_, mask)| *mask >> c & 1 == 1)
                .map(|(i, _)| i * words + c)
        };
        match column {
            Column::Number => {
                for at in changed() {
                    next[at] = next[at].wrapping_add(input.signed()?);
                }
            }
            Column::Packed => {
                for byte in 0..4 {
                    for at in changed() {
                        next[at] ^= i32::from(input.byte()?) << (byte * 8);
                    }
                }
            }
        }
    }
    Ok(())
}

/// Alternating runs: how many words are unchanged, how many changed, then those differences.
fn encode_words(out: &mut Writer, column: Column, base: &[i32], next: &[i32]) {
    let was = |i: usize| base.get(i).copied().unwrap_or(0);
    let mut at = 0;
    while at < next.len() {
        let same = (at..next.len()).take_while(|&i| next[i] == was(i)).count();
        let start = at + same;
        let changed = (start..next.len()).take_while(|&i| next[i] != was(i)).count();
        out.unsigned(same as u32);
        out.unsigned(changed as u32);
        at = start + changed;
        for (word, i) in next[start..at].iter().zip(start..) {
            match column {
                Column::Number => out.signed(word.wrapping_sub(was(i))),
                Column::Packed => out.bytes.extend((word ^ was(i)).to_le_bytes()),
            }
        }
    }
}

fn decode_words(input: &mut Reader, column: Column, base: &[i32], next: &mut [i32]) -> Result<(), WireError> {
    let shared = base.len().min(next.len());
    next[..shared].copy_from_slice(&base[..shared]);
    let mut at = 0;
    while at < next.len() {
        let same = input.unsigned()? as usize;
        let changed = input.unsigned()? as usize;
        if same + changed == 0 || same + changed > next.len() - at {
            return Err(WireError::Invalid("run length"));
        }
        at += same;
        for word in &mut next[at..at + changed] {
            match column {
                Column::Number => *word = word.wrapping_add(input.signed()?),
                Column::Packed => *word ^= i32::from_le_bytes(input.take(4)?.try_into().unwrap()),
            }
        }
        at += changed;
    }
    Ok(())
}

const _: () = assert!(unit::WORDS <= WIDEST && crate::generated::projectile::WORDS <= WIDEST);

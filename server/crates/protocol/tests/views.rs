//! The delta codec over random worlds, and the golden vectors that the TypeScript decoder is held to.
use proptest::prelude::*;
use protocol::delta::{apply, encode};
use protocol::generated::{ABI_VERSION, building, event, player, projectile, tile, unit, view_header as h};
use protocol::wire::{ClientFrame, ServerFrame};
use serde_json::{Value, json};

/// Records with unique ids in the first word, and a mix of small and wild numbers elsewhere.
fn records(words: usize, max: usize) -> impl Strategy<Value = Vec<Vec<i32>>> {
    let word = prop_oneof![3 => 0..2000i32, 1 => any::<i32>()];
    prop::collection::btree_map(0..40i32, prop::collection::vec(word, words - 1), 0..max).prop_map(|records| {
        records
            .into_iter()
            .map(|(id, rest)| std::iter::once(id << 16 | id).chain(rest).collect())
            .collect()
    })
}

fn view() -> impl Strategy<Value = Vec<i32>> {
    let free = |words, max| prop::collection::vec(prop::collection::vec(any::<i32>(), words), 0..max);
    (
        any::<i32>(),
        (records(unit::WORDS, 30), any::<bool>()),
        records(building::WORDS, 20),
        records(projectile::WORDS, 10),
        free(event::WORDS, 6),
        free(tile::WORDS, 40),
        prop::collection::vec(prop_oneof![Just(0), Just(-1), any::<i32>()], 0..40),
        free(player::WORDS, 3),
    )
        .prop_map(
            |(tick, (mut units, shuffled), buildings, projectiles, events, tiles, fog, players)| {
                if shuffled {
                    units.reverse();
                }
                let mut words = vec![0; h::WORDS];
                words[h::ABI] = ABI_VERSION as i32;
                words[h::TICK] = tick;
                words[h::FOG_WORDS] = fog.len() as i32;
                for (at, section) in [
                    (h::UNITS, units),
                    (h::BUILDINGS, buildings),
                    (h::PROJECTILES, projectiles),
                    (h::EVENTS, events),
                    (h::TILES, tiles),
                ] {
                    words[at] = section.len() as i32;
                    words.extend(section.into_iter().flatten());
                }
                words.extend(fog);
                words[h::PLAYERS] = players.len() as i32;
                words.extend(players.into_iter().flatten());
                words
            },
        )
}

proptest! {
    #[test]
    fn applying_a_delta_gives_the_next_view(base in view(), next in view()) {
        prop_assert_eq!(&apply(&base, &encode(&base, &next).unwrap()).unwrap(), &next);
        prop_assert_eq!(&apply(&[], &encode(&[], &next).unwrap()).unwrap(), &next);
    }

    #[test]
    fn an_unchanged_view_is_tiny(base in view()) {
        let moving = base[h::EVENTS] as usize * event::WORDS + base[h::TILES] as usize * tile::WORDS;
        let records = (base[h::UNITS] + base[h::BUILDINGS] + base[h::PROJECTILES]) as usize;
        prop_assert!(encode(&base, &base).unwrap().len() <= 60 + records + moving * 6);
    }

    #[test]
    fn damaged_deltas_never_panic(base in view(), next in view(), at in any::<prop::sample::Index>(), byte in any::<u8>()) {
        let mut delta = encode(&base, &next).unwrap();
        let at = at.index(delta.len());
        delta[at] = byte;
        let _ = apply(&base, &delta);
        let _ = apply(&base, &delta[..at]);
    }

    #[test]
    fn random_bytes_never_panic(bytes in prop::collection::vec(any::<u8>(), 0..200)) {
        let _ = ClientFrame::decode(&bytes);
        let _ = ServerFrame::decode(&bytes);
        let _ = apply(&[], &bytes);
    }

    #[test]
    fn view_frames_survive_the_wire(number in any::<u32>(), base in any::<u32>(), payload in prop::collection::vec(0..4u8, 0..600)) {
        let frame = ServerFrame::View { number, base, payload };
        prop_assert_eq!(ServerFrame::decode(&frame.encode()).unwrap(), frame);
    }
}

#[test]
fn client_frames_are_checked_for_shape() {
    let command = |words: Vec<i32>| {
        ClientFrame::decode(
            &ClientFrame::Commands {
                seq: 7,
                commands: vec![words],
            }
            .encode(),
        )
    };
    assert!(command(vec![1, 10, 20, 0, 0, 2, 65537, 131074]).is_ok());
    assert!(command(vec![1, 10, 20, 0, 0, 3, 65537]).is_err(), "unit count");
    assert!(command(vec![1, 10, 20, 0, 0, -1]).is_err(), "negative unit count");
    assert!(command(vec![999, 0, 0, 0, 0, 0]).is_err(), "unknown command");
    assert!(command(vec![1, 2]).is_err(), "too short");
    let empty = ClientFrame::Commands {
        seq: 1,
        commands: vec![],
    };
    assert!(ClientFrame::decode(&empty.encode()).is_err());
    assert!(ClientFrame::decode(&vec![1; 40_000]).is_err(), "oversized");
}

/// A small, readable linear generator, so the vectors never depend on a library's random numbers.
fn golden_views() -> Vec<Vec<i32>> {
    let mut state = 1u32;
    let mut random = move |below: u32| {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((state >> 8) % below) as i32
    };
    let mut views = Vec::new();
    for step in 0..6 {
        let units = [0, 3, 40, 41, 38, 2][step];
        let mut words = vec![0; h::WORDS];
        words[h::ABI] = ABI_VERSION as i32;
        words[h::TICK] = step as i32 * 2;
        words[h::SIZE] = 16;
        for i in 0..units {
            // Every seventh unit is replaced by a new one as the steps go on.
            let generation = if i % 7 == 3 { step as i32 } else { 1 };
            let packed = random(4) << 16 | 1 << 8 | 5;
            words.extend([
                generation << 16 | i,
                packed,
                i * 1024 + random(300) - 150,
                8192 + step as i32 * 64,
            ]);
            words.extend([
                random(256) << 16 | 40,
                i32::from_le_bytes([200 - step as u8, 90, random(100) as u8, 0xff]),
            ]);
        }
        words[h::UNITS] = units;
        for i in 0..4 {
            words.extend([
                1 << 16 | i,
                3 << 8 | i,
                i << 16 | 7,
                (step as i32 * 20) << 8 | 255,
                random(50),
            ]);
        }
        words[h::BUILDINGS] = 4;
        words.extend([9, 300, -5, 77, 1 << 20, -(1 << 20), i32::MIN]);
        words[h::PROJECTILES] = 1;
        words.extend([step as i32 * 2 - 1, 0x0001_0206, 5000, 6000, i32::MAX]);
        words[h::EVENTS] = 1;
        let tiles = if step == 0 { 256 } else { random(5) };
        for i in 0..tiles {
            words.extend([if step == 0 { i } else { i * 9 }, random(1 << 24)]);
        }
        words[h::TILES] = tiles;
        words.extend((0..16).map(|i| if i < step as i32 * 3 { -1 } else { 0x5555_5555 }));
        words[h::FOG_WORDS] = 16;
        for id in 0..2 {
            words.extend((0..player::WORDS as i32).map(|i| if i % 9 == step as i32 { random(100_000) } else { id + i }));
        }
        words[h::PLAYERS] = 2;
        views.push(words);
    }
    views
}

#[test]
fn golden_vectors_are_current() {
    let hex = |bytes: &[u8]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let mut base: Vec<i32> = Vec::new();
    let mut views = Vec::new();
    for (i, next) in golden_views().into_iter().enumerate() {
        let payload = encode(&base, &next).unwrap();
        assert_eq!(apply(&base, &payload).unwrap(), next);
        let number = i as u32 + 1;
        let frame = ServerFrame::View {
            number,
            base: number - 1,
            payload: payload.clone(),
        };
        views.push(json!({ "payload": hex(&payload), "frame": hex(&frame.encode()), "view": next }));
        base = next;
    }
    let commands = vec![vec![1, 5000, -3, 0, 1, 2, 65537, i32::MIN], vec![22, 4, 0, 0, 0, 0]];
    let client = [
        json!({ "commands": { "seq": 300, "commands": commands }, "frame": hex(&ClientFrame::Commands { seq: 300, commands }.encode()) }),
        json!({ "ack": 1000, "frame": hex(&ClientFrame::Ack { view: 1000 }.encode()) }),
        json!({ "inspect": [5, 65540], "frame": hex(&ClientFrame::Inspect { seq: 5, building: 65540 }.encode()) }),
        json!({ "check": [6, 2, 100, 127, 3], "frame": hex(&ClientFrame::CheckBuild { seq: 6, kind: 2, x: 100, y: 127, rotation: 3 }.encode()) }),
        json!({ "ping": u32::MAX, "frame": hex(&ClientFrame::Ping { sent: u32::MAX }.encode()) }),
    ];
    let server = [
        json!({ "reply": [301, 7], "frame": hex(&ServerFrame::Reply { seq: 301, code: 7 }.encode()) }),
        json!({ "inspected": [5, [1, -2, 300]], "frame": hex(&ServerFrame::Inspected { seq: 5, words: vec![1, -2, 300] }.encode()) }),
        json!({ "pong": u32::MAX, "frame": hex(&ServerFrame::Pong { sent: u32::MAX }.encode()) }),
    ];
    let current = json!({ "views": views, "client": client, "server": server });
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/golden.json");
    if std::env::var_os("UPDATE_GOLDEN").is_some() {
        std::fs::write(path, current.to_string() + "\n").unwrap();
    }
    let mut stored: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    // Compressed bytes may differ between processors, so those only have to decode to the same payload.
    for (ours, theirs) in current["views"]
        .as_array()
        .unwrap()
        .iter()
        .zip(stored["views"].as_array_mut().unwrap())
    {
        let text = theirs["frame"].as_str().unwrap();
        let bytes: Vec<u8> = (0..text.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap())
            .collect();
        let Ok(ServerFrame::View { payload, .. }) = ServerFrame::decode(&bytes) else {
            panic!("not a view")
        };
        assert_eq!(hex(&payload), ours["payload"].as_str().unwrap());
        theirs["frame"] = ours["frame"].clone();
    }
    assert!(
        stored == current,
        "the wire format changed: raise PROTOCOL_VERSION and run again with UPDATE_GOLDEN=1"
    );
}

//! Binary match frames. The first byte of a frame is its kind.
use crate::generated::command;
use flate2::{Compression, read::DeflateDecoder, write::DeflateEncoder};
use std::io::{Read, Write};

/// Largest binary frame a client may send.
pub const MAX_CLIENT_FRAME: usize = 32 * 1024;
/// `[command, a, b, c, d, n]` before the unit ids.
pub const COMMAND_HEAD: usize = 6;
/// As many as the engine holds in one world.
pub const MAX_COMMAND_UNITS: usize = 6000;
pub const MAX_BATCH: usize = 32;
/// Views below this size don't gain from compression.
const DEFLATE_FROM: usize = 128;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum WireError {
    #[error("the frame ends too early")]
    Truncated,
    #[error("the frame has bytes left over")]
    Trailing,
    #[error("unknown frame kind {0}")]
    UnknownFrame(u8),
    #[error("invalid frame: {0}")]
    Invalid(&'static str),
}

#[derive(Default)]
pub struct Writer {
    pub bytes: Vec<u8>,
}

impl Writer {
    pub fn unsigned(&mut self, mut value: u32) {
        while value >= 0x80 {
            self.bytes.push(value as u8 | 0x80);
            value >>= 7;
        }
        self.bytes.push(value as u8);
    }

    /// Zigzag, so that small negative numbers stay short.
    pub fn signed(&mut self, value: i32) {
        self.unsigned((value << 1 ^ value >> 31) as u32);
    }

    fn words(&mut self, words: &[i32]) {
        self.unsigned(words.len() as u32);
        words.iter().for_each(|w| self.signed(*w));
    }
}

pub struct Reader<'a> {
    bytes: &'a [u8],
}

impl<'a> Reader<'a> {
    pub fn new(bytes: &'a [u8]) -> Self {
        Self { bytes }
    }

    pub fn byte(&mut self) -> Result<u8, WireError> {
        let (first, rest) = self.bytes.split_first().ok_or(WireError::Truncated)?;
        self.bytes = rest;
        Ok(*first)
    }

    pub fn take(&mut self, count: usize) -> Result<&'a [u8], WireError> {
        let (taken, rest) = self.bytes.split_at_checked(count).ok_or(WireError::Truncated)?;
        self.bytes = rest;
        Ok(taken)
    }

    pub fn unsigned(&mut self) -> Result<u32, WireError> {
        let mut value = 0u32;
        for shift in (0..35).step_by(7) {
            let byte = self.byte()?;
            if shift == 28 && byte > 0x0f {
                return Err(WireError::Invalid("number too long"));
            }
            value |= u32::from(byte & 0x7f) << shift;
            if byte < 0x80 {
                return Ok(value);
            }
        }
        Err(WireError::Invalid("number too long"))
    }

    pub fn signed(&mut self) -> Result<i32, WireError> {
        let value = self.unsigned()?;
        Ok((value >> 1) as i32 ^ -((value & 1) as i32))
    }

    fn words(&mut self, max: usize) -> Result<Vec<i32>, WireError> {
        let count = self.unsigned()? as usize;
        if count > max {
            return Err(WireError::Invalid("too many words"));
        }
        (0..count).map(|_| self.signed()).collect()
    }

    pub fn finish(&self) -> Result<(), WireError> {
        if self.bytes.is_empty() {
            Ok(())
        } else {
            Err(WireError::Trailing)
        }
    }
}

/// Frames a player's browser sends during a match. `seq` ties a reply to its request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ClientFrame {
    /// Commands numbered `seq`, `seq + 1`, ...
    Commands {
        seq: u32,
        commands: Vec<Vec<i32>>,
    },
    /// The view with this number has been decoded.
    Ack {
        view: u32,
    },
    Inspect {
        seq: u32,
        building: u32,
    },
    CheckBuild {
        seq: u32,
        kind: u32,
        x: u32,
        y: u32,
        rotation: u32,
    },
    Ping {
        sent: u32,
    },
}

const COMMANDS: u8 = 0x01;
const ACK: u8 = 0x02;
const INSPECT: u8 = 0x03;
const CHECK_BUILD: u8 = 0x04;
const PING: u8 = 0x05;

impl ClientFrame {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Writer::default();
        let mut head = |kind: u8, numbers: &[u32]| {
            out.bytes.push(kind);
            numbers.iter().for_each(|n| out.unsigned(*n));
        };
        match self {
            Self::Commands { seq, commands } => {
                head(COMMANDS, &[*seq, commands.len() as u32]);
                commands.iter().for_each(|words| out.words(words));
            }
            Self::Ack { view } => head(ACK, &[*view]),
            Self::Inspect { seq, building } => head(INSPECT, &[*seq, *building]),
            Self::CheckBuild {
                seq,
                kind,
                x,
                y,
                rotation,
            } => head(CHECK_BUILD, &[*seq, *kind, *x, *y, *rotation]),
            Self::Ping { sent } => head(PING, &[*sent]),
        }
        out.bytes
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, WireError> {
        if bytes.len() > MAX_CLIENT_FRAME {
            return Err(WireError::Invalid("frame too large"));
        }
        let mut input = Reader::new(bytes);
        let frame = match input.byte()? {
            COMMANDS => {
                let seq = input.unsigned()?;
                let count = input.unsigned()? as usize;
                if count == 0 || count > MAX_BATCH {
                    return Err(WireError::Invalid("batch size"));
                }
                let commands = (0..count).map(|_| read_command(&mut input)).collect::<Result<_, _>>()?;
                Self::Commands { seq, commands }
            }
            ACK => Self::Ack { view: input.unsigned()? },
            INSPECT => Self::Inspect {
                seq: input.unsigned()?,
                building: input.unsigned()?,
            },
            CHECK_BUILD => Self::CheckBuild {
                seq: input.unsigned()?,
                kind: input.unsigned()?,
                x: input.unsigned()?,
                y: input.unsigned()?,
                rotation: input.unsigned()?,
            },
            PING => Self::Ping { sent: input.unsigned()? },
            other => return Err(WireError::UnknownFrame(other)),
        };
        input.finish()?;
        Ok(frame)
    }
}

/// Checks the shape only. What the numbers mean is for the simulation to judge.
fn read_command(input: &mut Reader) -> Result<Vec<i32>, WireError> {
    let words = input.words(COMMAND_HEAD + MAX_COMMAND_UNITS)?;
    if words.len() < COMMAND_HEAD || words[5] as usize != words.len() - COMMAND_HEAD {
        return Err(WireError::Invalid("command length"));
    }
    if !(command::MOVE..=command::SURRENDER).contains(&words[0]) {
        return Err(WireError::Invalid("unknown command"));
    }
    Ok(words)
}

/// Frames the server sends during a match.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ServerFrame {
    /// `base` is the number of the view this one is relative to, 0 for a full view. `payload` is inflated.
    View {
        number: u32,
        base: u32,
        payload: Vec<u8>,
    },
    /// The `Reject` code for a command or a placement check.
    Reply {
        seq: u32,
        code: u32,
    },
    /// Empty when the building is not the player's own.
    Inspected {
        seq: u32,
        words: Vec<i32>,
    },
    Pong {
        sent: u32,
    },
}

/// A reply code beside the simulation's `Reject` codes: the client sent too much, so nobody judged the request.
pub const THROTTLED: u32 = 255;

const VIEW: u8 = 0x81;
const VIEW_DEFLATED: u8 = 0x82;
const REPLY: u8 = 0x83;
const INSPECTED: u8 = 0x84;
const PONG: u8 = 0x85;

impl ServerFrame {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Writer::default();
        match self {
            Self::View { number, base, payload } => {
                let deflated = (payload.len() >= DEFLATE_FROM)
                    .then(|| deflate(payload))
                    .filter(|d| d.len() < payload.len());
                out.bytes.push(if deflated.is_some() { VIEW_DEFLATED } else { VIEW });
                out.unsigned(*number);
                out.unsigned(*base);
                out.bytes.extend_from_slice(deflated.as_deref().unwrap_or(payload));
            }
            Self::Reply { seq, code } => {
                out.bytes.push(REPLY);
                out.unsigned(*seq);
                out.unsigned(*code);
            }
            Self::Inspected { seq, words } => {
                out.bytes.push(INSPECTED);
                out.unsigned(*seq);
                out.words(words);
            }
            Self::Pong { sent } => {
                out.bytes.push(PONG);
                out.unsigned(*sent);
            }
        }
        out.bytes
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, WireError> {
        let mut input = Reader::new(bytes);
        let frame = match input.byte()? {
            kind @ (VIEW | VIEW_DEFLATED) => {
                let (number, base) = (input.unsigned()?, input.unsigned()?);
                let body = std::mem::take(&mut input.bytes);
                let payload = if kind == VIEW { body.to_vec() } else { inflate(body)? };
                Self::View { number, base, payload }
            }
            REPLY => Self::Reply {
                seq: input.unsigned()?,
                code: input.unsigned()?,
            },
            INSPECTED => Self::Inspected {
                seq: input.unsigned()?,
                words: input.words(1024)?,
            },
            PONG => Self::Pong { sent: input.unsigned()? },
            other => return Err(WireError::UnknownFrame(other)),
        };
        input.finish()?;
        Ok(frame)
    }
}

fn deflate(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = DeflateEncoder::new(Vec::with_capacity(bytes.len() / 2), Compression::new(3));
    encoder
        .write_all(bytes)
        .and_then(|()| encoder.finish())
        .expect("writing to memory cannot fail")
}

fn inflate(bytes: &[u8]) -> Result<Vec<u8>, WireError> {
    let mut out = Vec::new();
    let limit = 4 * crate::view::MAX_VIEW_WORDS as u64;
    DeflateDecoder::new(bytes)
        .take(limit)
        .read_to_end(&mut out)
        .map_err(|_| WireError::Invalid("damaged compression"))?;
    Ok(out)
}

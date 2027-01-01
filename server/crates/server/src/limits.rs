//! Request limits. Redis counts per window, so limits hold across restarts and several servers. Messages on one
//! WebSocket are counted in memory, because asking Redis for each command would be slower than the command.
use crate::error::{ErrorCode, Failure, Result};
use redis::{Script, aio::ConnectionManager};
use sha2::{Digest, Sha256};
use std::{net::IpAddr, time::Instant};

#[derive(Clone)]
pub struct Limiter {
    redis: ConnectionManager,
    scale: u32,
}

pub struct Limit {
    pub name: &'static str,
    pub count: u32,
    pub seconds: u32,
}

impl Limiter {
    pub fn new(redis: ConnectionManager, scale: u32) -> Self {
        Self { redis, scale }
    }

    /// Counts one use by `who`. Fails closed: without Redis nothing that needs a limit works.
    pub async fn take(&self, limit: &Limit, who: impl AsRef<[u8]>) -> Result<()> {
        // Hashed so that Redis never holds addresses or emails.
        let who = Sha256::digest(who.as_ref());
        let key = format!("limit:{}:{}", limit.name, hex(&who[..12]));
        let script = Script::new(
            "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n",
        );
        let used: u32 = script
            .key(key)
            .arg(limit.seconds)
            .invoke_async(&mut self.redis.clone())
            .await?;
        if used > limit.count * self.scale {
            metrics::counter!("sod_rate_limited_total", "limit" => limit.name).increment(1);
            return Err(Failure::new(ErrorCode::TooManyRequests, "too many requests, try again later"));
        }
        Ok(())
    }
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// One household or server usually holds a whole IPv6 /64.
pub fn network(ip: IpAddr) -> String {
    match ip.to_canonical() {
        IpAddr::V4(ip) => ip.to_string(),
        IpAddr::V6(ip) => format!("{:?}", &ip.segments()[..4]),
    }
}

/// Token bucket for one connection.
#[derive(Debug)]
pub struct Bucket {
    tokens: f64,
    burst: f64,
    per_second: f64,
    at: Instant,
}

impl Bucket {
    pub fn new(per_second: u32, burst: u32) -> Self {
        Self {
            tokens: burst.into(),
            burst: burst.into(),
            per_second: per_second.into(),
            at: Instant::now(),
        }
    }

    pub fn take(&mut self, now: Instant) -> bool {
        self.tokens = (self.tokens + now.duration_since(self.at).as_secs_f64() * self.per_second).min(self.burst);
        self.at = now;
        let allowed = self.tokens >= 1.0;
        if allowed {
            self.tokens -= 1.0;
        }
        allowed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn a_bucket_allows_a_burst_and_then_its_rate() {
        let mut bucket = Bucket::new(10, 5);
        let start = Instant::now();
        assert_eq!((0..20).filter(|_| bucket.take(start)).count(), 5);
        let later = start + Duration::from_millis(250);
        assert_eq!((0..20).filter(|_| bucket.take(later)).count(), 2);
    }

    #[test]
    fn addresses_group_by_network() {
        let of = |ip: &str| network(ip.parse().unwrap());
        assert_eq!(of("2001:db8:1:2::1"), of("2001:db8:1:2:ffff::9"));
        assert_ne!(of("2001:db8:1:2::1"), of("2001:db8:1:3::1"));
        assert_eq!(of("::ffff:10.0.0.1"), of("10.0.0.1"));
    }
}
